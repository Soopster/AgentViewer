// Server-only registration list. Metadata consumers must never import this file.
//
// It is also where behavior plugins meet the session runtime: beforeTurn runs
// on the shared send path (lib/sessionBackend.ts), and afterTurn runs off the
// runtime's turn-settled event, so every provider and every surface (Web, TUI,
// a goal continuation, a plugin's own follow-up) reaches both.
import type { SessionMessage } from '../types'
import type { MessagePick } from '../adapters/types'
import { isResearchSession } from '../sessionResearchPolicy'
import { PLUGIN_MANIFESTS } from './catalog'
import { createPluginBehaviorHost } from './behaviorHost'
import { applyPluginSettings } from './enablement'
import { readPluginSettingsFile } from './settingsFile'
import { PLUGIN_FOLLOW_UP_LIMIT, type PluginBeforeTurnContext, type PluginPermissionRequest, type PluginTurnTarget } from './behavior'
import type { PluginBehaviorModule } from './behavior'
import type { PluginManifest } from './types'
import { localPluginDiscovery, subscribeLocalPluginReload } from './localPlugins'
import { localBehaviorLoaders } from './localPluginRuntime'

/** Field a plugin follow-up turn carries; stripped before the provider sees the body. */
export const PLUGIN_FOLLOW_UP_FIELD = 'pluginFollowUp'
/** Transcript writes land just after the running entry clears, as for goals. */
const SETTLE_DELAY_MS = 2_000

type BehaviorState = {
  host: ReturnType<typeof createPluginBehaviorHost> | null
  /** The bundled plugins the host was built from. A dev reload can add one while the host lives on. */
  bundled?: string
  installed: boolean
  followUps: Map<string, number>
  /** The directory each session's last sent turn ran in. */
  directories?: Map<string, string>
  timers: Map<string, ReturnType<typeof setTimeout>>
}

declare global {
  // The settle listener outlives a Next dev reload with the runtime it observes.
  // eslint-disable-next-line no-var
  var __brumbyPluginBehaviorState: BehaviorState | undefined
}

const BUNDLED_BEHAVIORS: Record<string, () => Promise<PluginBehaviorModule>> = {
  analytics: async () => (await import('../../plugins/analytics/server')).behavior,
  'web-results': async () => (await import('../../plugins/web-results/server')).behavior,
  beads: async () => (await import('../../plugins/beads/server')).behavior,
  projects: async () => (await import('../../plugins/projects/server')).behavior,
  'project-memory': async () => (await import('../../plugins/project-memory/server')).behavior,
  corrections: async () => (await import('../../plugins/corrections/server')).behavior,
  'code-graph': async () => (await import('../../plugins/code-graph/server')).behavior,
  'adaptive-ui': async () => (await import('../../plugins/adaptive-ui/server')).behavior,
  tamagotchi: async () => (await import('../../plugins/tamagotchi/server')).behavior,
  'plan-review': async () => (await import('../../plugins/plan-review/server')).behavior,
  pstack: async () => (await import('../../plugins/pstack/server')).behavior,
  'matt-skills': async () => (await import('../../plugins/matt-skills/server')).behavior,
  'spec-kit': async () => (await import('../../plugins/spec-kit/server')).behavior,
  'compound-engineering': async () => (await import('../../plugins/compound-engineering/server')).behavior,
  'chief-of-staff': async () => (await import('../../plugins/chief-of-staff/server')).behavior,
  'second-opinion': async () => (await import('../../plugins/second-opinion/server')).behavior,
  advisor: async () => (await import('../../plugins/advisor/server')).behavior,
  'chestertons-fence': async () => (await import('../../plugins/chestertons-fence/server')).behavior,
  handoff: async () => (await import('../../plugins/handoff/server')).behavior,
  'composer-context': async () => (await import('../../plugins/composer-context/server')).behavior,
}

export const bundledPiToolLoaders = {
  'pi-interview': async () => (await import('../../plugins/pi-interview/server')).interviewTool,
}

function state(): BehaviorState {
  globalThis.__brumbyPluginBehaviorState ??= { host: null, installed: false, followUps: new Map(), timers: new Map() }
  return globalThis.__brumbyPluginBehaviorState
}

/** The process's behavior host, for read-path consumers (tool cards). */
export function pluginBehaviorHost() {
  applyPluginSettings(readPluginSettingsFile())
  return host()
}

const BUNDLED = JSON.stringify(
  (PLUGIN_MANIFESTS as readonly PluginManifest[]).map((manifest) => [manifest.id, manifest.behavior, manifest.tools?.map((tool) => tool.name)]),
)

function host() {
  const current = state()
  if (current.host && current.bundled !== BUNDLED) {
    current.host.dispose()
    current.host = null
  }
  if (!current.host) {
    // Local plugins (the user's mods) join the bundled behaviors in one ordered pipeline.
    const local = localPluginDiscovery()
      .plugins.map((plugin) => plugin.manifest)
      .filter((manifest) => manifest.behavior || manifest.tools?.length)
    current.host = createPluginBehaviorHost([...(PLUGIN_MANIFESTS as readonly PluginManifest[]), ...local], { ...BUNDLED_BEHAVIORS, ...localBehaviorLoaders() })
    current.bundled = BUNDLED
  }
  return current.host
}

subscribeLocalPluginReload(() => {
  const current = state()
  const wasActive = current.host !== null
  current.host?.dispose()
  current.host = null
  for (const timer of current.timers.values()) clearTimeout(timer)
  current.timers.clear()
  // Re-arm metadata observers for turns already running; modules remain lazy.
  if (wasActive) host()
})

const targetKey = (target: PluginTurnTarget) => `${target.provider}@${target.providerInstanceId ?? ''}:${target.sessionId}`

export async function applyPluginBeforeTurn(context: PluginBeforeTurnContext): Promise<Record<string, unknown>> {
  // Catch changes from another Web/TUI process before activating anything.
  applyPluginSettings(readPluginSettingsFile())
  installSettledTurnObserver()
  const fromPlugin = typeof context.body[PLUGIN_FOLLOW_UP_FIELD] === 'string'
  // A turn the user sent ends any run of plugin follow-ups.
  if (!fromPlugin) state().followUps.delete(targetKey(context.target))
  const typed = context.body.message
  const body = await host().beforeTurn(context)
  // A `!command` goes to a shell as it stands: context added to it would be run.
  if (typeof typed === 'string' && typed.trimStart().startsWith('!')) body.message = typed
  delete body[PLUGIN_FOLLOW_UP_FIELD]
  if (typeof body.cwd === 'string' && body.cwd.trim()) {
    const directories = (state().directories ??= new Map())
    directories.set(targetKey(context.target), body.cwd)
    if (directories.size > 500) directories.delete(directories.keys().next().value!)
  }
  return body
}

/** Idempotent. Registered on the first send, which is when the send path is loaded. */
function installSettledTurnObserver(): void {
  const current = state()
  if (current.installed) return
  current.installed = true
  void import('../sessionRuntime').then(({ onTurnSettled }) =>
    onTurnSettled((event) => {
      if (!host().observesSettledTurns()) return
      const target: PluginTurnTarget = {
        provider: event.provider,
        sessionId: event.sessionId,
        ...(event.providerInstanceId ? { providerInstanceId: event.providerInstanceId } : {}),
      }
      if (isResearchSession(target)) return
      const key = targetKey(target)
      const existing = current.timers.get(key)
      if (existing) clearTimeout(existing)
      const timer = setTimeout(() => {
        current.timers.delete(key)
        void runAfterTurn(target, event.startedAt)
      }, SETTLE_DELAY_MS)
      if (typeof timer === 'object' && timer && 'unref' in timer) (timer as { unref: () => void }).unref()
      current.timers.set(key, timer)
    }),
  )
}

/**
 * The turn a follow-up is sent as. It carries the directory the session runs in: without
 * one a provider falls back to this process's own, and the agent's tools act on the wrong repository.
 */
export async function pluginFollowUpBody(target: PluginTurnTarget, pluginId: string, message: string): Promise<Record<string, unknown>> {
  let cwd = state().directories?.get(targetKey(target))
  if (!cwd) {
    try {
      cwd = (await (await import('../sessionReads')).readViewSessionInfo(target.sessionId, target.provider))?.cwd ?? undefined
    } catch {
      /* sent without one */
    }
  }
  return { message, [PLUGIN_FOLLOW_UP_FIELD]: pluginId, ...(cwd ? { cwd } : {}) }
}

const SHARED_READ_MS = 2_000

async function runAfterTurn(target: PluginTurnTarget, startedAt?: number): Promise<void> {
  applyPluginSettings(readPluginSettingsFile())
  const { getRunningSession } = await import('../sessionRuntime')
  // Another turn started in the settle window: it will settle again.
  if (getRunningSession(target.sessionId, { provider: target.provider, providerInstanceId: target.providerInstanceId })) return
  const key = targetKey(target)
  const followUps = state().followUps.get(key) ?? 0
  const scoped = async <T>(run: () => Promise<T>): Promise<T> => {
    if (!target.providerInstanceId) return run()
    const { withProviderInstance } = await import('../providerInstances')
    return withProviderInstance(target.providerInstanceId, target.provider, run)
  }
  const read = (limit: number, only?: MessagePick) =>
    scoped(async () => {
      const { listViewSessionMessages } = await import('../sessionReads')
      return listViewSessionMessages(target.sessionId, { limit, offset: 0, tail: true, ...(only ? { only, diffsMayFollow: true } : {}) }, target.provider)
    })
  // The hooks run one after another and several want the same tail, megabytes of it.
  let shared: { limit: number; messages: Promise<SessionMessage[]> } | undefined
  const readMessages = async (wanted = 200, only?: MessagePick) => {
    const limit = Math.max(1, Math.min(wanted, 2_000))
    if (only) return read(limit, only)
    if (!shared || shared.limit < limit) {
      const current = (shared = { limit, messages: read(limit) })
      // A hook may take minutes over a model call.
      const forget = () => {
        if (shared === current) shared = undefined
      }
      setTimeout(forget, SHARED_READ_MS).unref?.()
      current.messages.catch(forget)
    }
    return (await shared.messages).slice(-limit)
  }
  const followUp = await host().afterTurn({ target, readMessages, followUps, startedAt })
  if (!followUp) return
  if (followUps >= PLUGIN_FOLLOW_UP_LIMIT) {
    console.warn(`[plugins] ${followUp.pluginId} asked for a follow-up after ${followUps} in a row; stopping until the user sends a turn`)
    return
  }
  state().followUps.set(key, followUps + 1)
  try {
    await scoped(async () => {
      const { streamViewSessionTurn } = await import('../sessionBackend')
      const response = await streamViewSessionTurn({
        sessionId: target.sessionId,
        provider: target.provider,
        signal: new AbortController().signal,
        body: await pluginFollowUpBody(target, followUp.pluginId, followUp.message),
      })
      if (!response.ok) throw new Error((await response.text().catch(() => '')) || `Follow-up rejected (${response.status})`)
      // Drain the stream so the provider actually runs the turn.
      const reader = response.body?.getReader()
      if (reader)
        while (!(await reader.read()).done) {
          /* drain */
        }
    })
  } catch (error) {
    console.error(`[plugins] ${followUp.pluginId} follow-up failed:`, error)
  }
}

/** Plugins' say on a message sent into a running turn: the rewritten text, or a PluginTurnBlockedError. */
export async function applyPluginBeforeSteer(target: PluginTurnTarget, message: string, signal: AbortSignal = new AbortController().signal): Promise<string> {
  applyPluginSettings(readPluginSettingsFile())
  if (!host().observesSteering()) return message
  return host().beforeSteer({ target, signal, message })
}

/**
 * Ask plugins about a tool approval before a person sees it. Null means ask the
 * person. Every provider's approval bridge calls this, so a plugin's policy
 * holds whichever agent is running.
 */
export async function decidePermissionByPlugins(
  target: PluginTurnTarget,
  request: PluginPermissionRequest,
  signal?: AbortSignal,
): Promise<{ pluginId: string; decision: 'allow' | 'deny'; reason?: string } | null> {
  applyPluginSettings(readPluginSettingsFile())
  if (!host().decidesPermissions()) return null
  const decided = await host().permission({ target, request, signal })
  if (decided)
    console.info(
      `[plugins] ${decided.pluginId} ${decided.decision === 'allow' ? 'approved' : 'denied'} ${request.toolName ?? request.kind}${decided.reason ? `: ${decided.reason}` : ''}`,
    )
  return decided
}
