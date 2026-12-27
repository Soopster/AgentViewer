// Claude's model list, and the fallback-model chain that every Claude query
// shares.
//
// Reading the model list means asking a Claude CLI subprocess, which is why so
// much care sits here: the last list is kept on disk so that a new process does
// not wait 1-3s for one, `maxTurns: 0` with a never-yielding prompt services
// the control RPCs without burning an API round-trip, and an empty result is
// retried rather than cached, because a genuinely model-less install does not
// happen in practice while a not-yet-ready one does.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { claudeProcessSpawnOptions } from './claudeProcessSpawner'
import { PROVIDER_MODEL_DISCOVERY_TIMEOUT_MS } from './providerWarmup'
import { currentProviderInstanceId } from './providerInstances'
import { CLAUDE_MODEL_LISTING_MCP_OPTIONS, openPrompt } from './sdkControlQuery'
import type { SessionModelInfo } from './types'
import { withTimeout } from './withTimeout'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    if (typeof timer === 'object' && timer && 'unref' in timer) (timer as { unref: () => void }).unref()
  })
}

export function claudeFallbackModelChain(): string | undefined {
  const value = process.env.AGENT_VIEWER_CLAUDE_FALLBACK_MODELS
    ?? process.env.CLAUDE_FALLBACK_MODELS
    ?? process.env.CLAUDE_FALLBACK_MODEL
  if (!value) return undefined
  const models = value.split(',').map((model) => model.trim()).filter(Boolean)
  return models.length > 0 ? models.join(',') : undefined
}

export async function readClaudeSupportedModelsOnce(): Promise<SessionModelInfo[]> {
  // `maxTurns: 0` + a never-yielding prompt iterator stops the SDK from
  // starting an actual model turn — the subprocess spins up, services the
  // `initializationResult` / `supportedModels` control RPCs, and shuts down
  // via `q.close()`. The legacy `prompt: 'ping'` + `maxTurns: 1` pattern
  // would burn a full API round-trip on every cache miss.
  const fallbackModel = claudeFallbackModelChain()
  const q = query({
    prompt: openPrompt(),
    options: {
      // No explicit model — let the CLI boot with its own default so this
      // works on custom deployments (Bedrock/Vertex, proxied base URLs,
      // non-default ANTHROPIC_MODEL) instead of a literal that may not
      // resolve there.
      ...(fallbackModel ? { fallbackModel } : {}),
      persistSession: false,
      maxTurns: 0,
      enableFileCheckpointing: true,
      // No approval surface on a model listing — see sdkControlQuery.ts.
      permissionPrompts: 'none',
      ...CLAUDE_MODEL_LISTING_MCP_OPTIONS,
      ...claudeProcessSpawnOptions(),
    },
  })

  try {
    const initialization = await withTimeout(
      q.initializationResult(),
      PROVIDER_MODEL_DISCOVERY_TIMEOUT_MS,
      'Claude model discovery',
    )
    const supportedModels = await q.supportedModels().catch(() => [] as SessionModelInfo[])
    return supportedModels.length > 0
      ? supportedModels
      : (initialization.models ?? [])
  } finally {
    q.close()
  }
}

// Retry delays for a not-yet-ready model list, not a genuinely model-less
// install. On some systems — custom model configuration especially (a
// non-default ANTHROPIC_MODEL, a custom base URL, Bedrock/Vertex — anything
// where the CLI enumerates models from somewhere other than its own static
// table) — the very first query right after a fresh subprocess spawn can
// come back before that recognition has finished, both on
// initializationResult() and supportedModels(). A real zero-model install
// doesn't happen in practice, so treat an empty result as "not ready yet"
// and retry with backoff rather than caching/returning it as final.
export const CLAUDE_MODELS_RETRY_DELAYS_MS = [300, 800, 1500, 3000]

async function readClaudeSupportedModelsWithRetry(): Promise<SessionModelInfo[]> {
  let models = await readClaudeSupportedModelsOnce()
  for (const wait of CLAUDE_MODELS_RETRY_DELAYS_MS) {
    if (models.length > 0) break
    await delay(wait)
    models = await readClaudeSupportedModelsOnce()
  }
  return models
}

// The list belongs to the install, not to a session, yet it was re-read on
// every session opened — a fresh CLI subprocess each time, so browsing Claude
// sessions spawned one per selection. It is cached per provider instance and
// served stale while a refresh runs; an empty answer is never cached (see the
// retry note above). The last list is also kept on disk: a server used to hold a
// whole idle CLI from boot (~45MB) so that its first reader would not wait for one.
export const CLAUDE_MODELS_CACHE_TTL_MS = 10 * 60_000
const claudeModelsCache = new Map<string, { models: SessionModelInfo[]; at: number }>()
const CLAUDE_MODELS_FILE = path.join(/* turbopackIgnore: true */ process.cwd(), '.agent-viewer-data', 'claude-models.json')
type SavedModels = Record<string, { models: SessionModelInfo[]; at: number }>

function readSavedModels(): SavedModels {
  try {
    const saved = JSON.parse(readFileSync(CLAUDE_MODELS_FILE, 'utf8')) as SavedModels
    return Object.fromEntries(Object.entries(saved).filter(([, entry]) => Array.isArray(entry?.models) && entry.models.length > 0 && Number.isFinite(entry.at)))
  } catch { return {} }
}

function saveModels(key: string, entry: SavedModels[string]): void {
  const partial = `${CLAUDE_MODELS_FILE}.${process.pid}.tmp`
  try {
    mkdirSync(path.dirname(CLAUDE_MODELS_FILE), { recursive: true })
    writeFileSync(partial, JSON.stringify({ ...readSavedModels(), [key]: entry }))
    renameSync(partial, CLAUDE_MODELS_FILE)
  } catch { rmSync(partial, { force: true }) }
}

const claudeModelsInflight = new Map<string, Promise<SessionModelInfo[]>>()

function refreshClaudeSupportedModels(key: string): Promise<SessionModelInfo[]> {
  const inflight = claudeModelsInflight.get(key)
  if (inflight) return inflight
  const read = readClaudeSupportedModelsWithRetry().then((models) => {
    if (models.length > 0) {
      const entry = { models, at: Date.now() }
      claudeModelsCache.set(key, entry)
      saveModels(key, entry)
    }
    return models
  })
  claudeModelsInflight.set(key, read)
  read.finally(() => claudeModelsInflight.delete(key)).catch(() => {})
  return read
}

export async function readClaudeSupportedModels(): Promise<SessionModelInfo[]> {
  const key = currentProviderInstanceId('claude')
  const cached = claudeModelsCache.get(key) ?? readSavedModels()[key]
  if (!cached) return refreshClaudeSupportedModels(key)
  claudeModelsCache.set(key, cached)
  if (Date.now() - cached.at >= CLAUDE_MODELS_CACHE_TTL_MS) {
    refreshClaudeSupportedModels(key).catch(() => {})
  }
  return cached.models
}
