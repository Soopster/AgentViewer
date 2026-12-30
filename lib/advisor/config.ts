// Advisor settings: one personal file, never read from a repository. A project that could set them could point
// the advisor at a model of its choosing, widen what is disclosed, or switch redaction off.
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { withFileLock } from '../fileLock'

export const ADVISOR_GIT_CONTEXTS = ['none', 'summary', 'patch'] as const
export type AdvisorGitContext = (typeof ADVISOR_GIT_CONTEXTS)[number]
export const ADVISOR_TOOL_POLICIES = ['full', 'summary', 'exclude'] as const
export type AdvisorToolPolicy = (typeof ADVISOR_TOOL_POLICIES)[number]

/** Who advises: a provider (and optionally one of its instances), a model and an effort. All but `provider` fall back to the provider's default. */
export type AdvisorModelRef = { provider: string; instanceId?: string; model?: string; effort?: string }

export type AdvisorConfig = {
  advisor: AdvisorModelRef | null
  fallback: AdvisorModelRef | null
  /** Characters of reconstructed conversation sent; whole messages only. 0 sends none. */
  contextMaxChars: number
  gitContext: AdvisorGitContext
  gitContextMaxChars: number
  redactSecrets: boolean
  /** Send the project's CLAUDE.md / AGENTS.md as untrusted review guidance. */
  rulesContext: boolean
  /** Null is unlimited. */
  maxCallsPerSession: number | null
  /** Skip a consultation when the asking model and the advisor are the same model. */
  disableSameModel: boolean
  /** Exact `provider/model` references allowed to consult. Empty allows all. */
  executorWhitelist: string[]
  toolPolicies: Record<string, AdvisorToolPolicy>
  planGate: boolean
  failureGate: boolean
  completionGate: boolean
  loopGate: boolean
  loopThreshold: number
  /** A repeated call is refused (true) or only answered with advice (false). */
  blockOnLoop: boolean
  /** Voluntary consultation only: no gates, no budget. */
  simpleMode: boolean
  outcomeLogging: boolean
}

export const DEFAULT_ADVISOR_CONFIG: AdvisorConfig = Object.freeze({
  advisor: null,
  fallback: null,
  contextMaxChars: 15_000,
  gitContext: 'summary',
  gitContextMaxChars: 20_000,
  redactSecrets: true,
  rulesContext: true,
  maxCallsPerSession: 5,
  disableSameModel: true,
  executorWhitelist: [],
  toolPolicies: {},
  planGate: false,
  failureGate: false,
  completionGate: false,
  loopGate: false,
  loopThreshold: 3,
  blockOnLoop: false,
  simpleMode: false,
  outcomeLogging: false,
}) as AdvisorConfig

export const ADVISOR_CONTEXT_ALL = 9_007_199_254_740_991

const safeInt = (value: unknown, min: number, max: number): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : undefined
const word = (value: unknown, max = 120): string | undefined =>
  typeof value === 'string' && value.trim() && value.length <= max && !/[\u0000-\u001f]/.test(value) ? value.trim() : undefined

export function normalizeModelRef(value: unknown): AdvisorModelRef | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  const provider = word(raw.provider, 40)
  if (!provider) return null
  return {
    provider,
    ...(word(raw.instanceId) ? { instanceId: word(raw.instanceId)! } : {}),
    ...(word(raw.model) ? { model: word(raw.model)! } : {}),
    ...(word(raw.effort, 20) ? { effort: word(raw.effort, 20)! } : {}),
  }
}

/** Anything unreadable or out of range reads as the default for that field; unknown fields are dropped. */
export function normalizeAdvisorConfig(value: unknown): AdvisorConfig {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  const d = DEFAULT_ADVISOR_CONFIG
  const flag = (key: keyof AdvisorConfig): boolean => (typeof raw[key] === 'boolean' ? (raw[key] as boolean) : (d[key] as boolean))
  const policies: Record<string, AdvisorToolPolicy> = {}
  if (raw.toolPolicies && typeof raw.toolPolicies === 'object' && !Array.isArray(raw.toolPolicies)) {
    for (const [tool, policy] of Object.entries(raw.toolPolicies as Record<string, unknown>).slice(0, 100))
      if (tool.length <= 80 && (ADVISOR_TOOL_POLICIES as readonly unknown[]).includes(policy)) policies[tool] = policy as AdvisorToolPolicy
  }
  return {
    advisor: normalizeModelRef(raw.advisor),
    fallback: normalizeModelRef(raw.fallback),
    contextMaxChars: safeInt(raw.contextMaxChars, 0, ADVISOR_CONTEXT_ALL) ?? d.contextMaxChars,
    gitContext: (ADVISOR_GIT_CONTEXTS as readonly unknown[]).includes(raw.gitContext) ? (raw.gitContext as AdvisorGitContext) : d.gitContext,
    gitContextMaxChars: safeInt(raw.gitContextMaxChars, 1_000, 200_000) ?? d.gitContextMaxChars,
    redactSecrets: flag('redactSecrets'),
    rulesContext: flag('rulesContext'),
    maxCallsPerSession: raw.maxCallsPerSession === null ? null : (safeInt(raw.maxCallsPerSession, 0, 10_000) ?? d.maxCallsPerSession),
    disableSameModel: flag('disableSameModel'),
    executorWhitelist: Array.isArray(raw.executorWhitelist)
      ? [
          ...new Set(
            raw.executorWhitelist.filter((entry): entry is string => typeof entry === 'string' && /^[^/\s]+\/\S+$/.test(entry) && entry.length <= 200),
          ),
        ].slice(0, 200)
      : [],
    toolPolicies: policies,
    planGate: flag('planGate'),
    failureGate: flag('failureGate'),
    completionGate: flag('completionGate'),
    loopGate: flag('loopGate'),
    loopThreshold: safeInt(raw.loopThreshold, 2, 50) ?? d.loopThreshold,
    blockOnLoop: flag('blockOnLoop'),
    simpleMode: flag('simpleMode'),
    outcomeLogging: flag('outcomeLogging'),
  }
}

export const defaultAdvisorDirectory = (): string => process.env.BRUMBY_ADVISOR_DIR || path.join(homedir(), '.brumby', 'advisor')
const configFile = (directory: string) => path.join(directory, 'advisor.json')

export async function readAdvisorConfig(directory = defaultAdvisorDirectory()): Promise<AdvisorConfig> {
  try {
    return normalizeAdvisorConfig(JSON.parse(await readFile(configFile(directory), 'utf8')))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return normalizeAdvisorConfig({})
    // A file that does not parse is never written over, and reads as defaults rather than as a wider disclosure.
    throw new Error(`Advisor settings at ${configFile(directory)} could not be read: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Merges a sparse change (`null` restores a field's default) and writes the whole file, atomically and 0600. */
export async function updateAdvisorConfig(change: Record<string, unknown>, directory = defaultAdvisorDirectory()): Promise<AdvisorConfig> {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  return withFileLock(configFile(directory), async () => {
    const current = await readAdvisorConfig(directory)
    const merged: Record<string, unknown> = { ...current }
    for (const [key, value] of Object.entries(change)) {
      if (!(key in DEFAULT_ADVISOR_CONFIG)) continue
      if (value === null && key !== 'maxCallsPerSession' && key !== 'advisor' && key !== 'fallback') delete merged[key]
      else merged[key] = value
    }
    const next = normalizeAdvisorConfig(merged)
    const temp = `${configFile(directory)}.${process.pid}.${Date.now()}.tmp`
    await writeFile(temp, JSON.stringify(next, null, 2), { mode: 0o600 })
    await chmod(temp, 0o600)
    await rename(temp, configFile(directory))
    return next
  })
}
