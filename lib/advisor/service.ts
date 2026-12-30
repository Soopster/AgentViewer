// The Advisor: assembles what to show, applies policy, makes one call and keeps a metadata-only ledger.
// Dependencies are injected so a smoke can run every rule without a model, a session store or a repository.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { AgentProvider, SessionMessage } from '../types'
import { callAdvisorModel, defaultAdvisorFor, type AdvisorCaller } from './advisorCall'
import { defaultAdvisorDirectory, readAdvisorConfig, type AdvisorConfig, type AdvisorModelRef } from './config'
import { buildAdvisorPrompt, neutralize } from './context'
import { detectGate, loopReason, type GateHit } from './gates'
import { AdvisorBudget, FollowUpStore, LoopDetector, advisorSkipReason, modelRefKey, redactSecrets } from './policy'

export type AdvisorCaller_ = { cwd?: string; session?: { provider: AgentProvider; sessionId: string } }
export type AdvisorAskArgs = { question?: string; draft?: string; gitContext?: string; followUpTo?: string }
export type AdvisorResult = { text: string; adviceId?: string; skipped?: true }
export type AdvisorTrigger = 'tool' | 'manual' | 'plan' | 'failure' | 'completion' | 'loop'

export type AdvisorDeps = {
  readConfig(): Promise<AdvisorConfig>
  call: AdvisorCaller
  readSession(session: { provider: AgentProvider; sessionId: string }): Promise<{ cwd?: string; model?: string } | null>
  readMessages(session: { provider: AgentProvider; sessionId: string }): Promise<SessionMessage[]>
  git(cwd: string, level: 'summary' | 'patch', maxChars: number): Promise<string>
  rules(cwd: string): Promise<{ origin: string; text: string }[]>
  directory(): string
}

const RULES_FILE_MAX = 8 * 1024
const RULES_TOTAL_MAX = 16 * 1024
const LEDGER_MAX_BYTES = 1024 * 1024
const GIT_TIMEOUT_MS = 5_000

const git = (cwd: string, args: string[]) =>
  new Promise<string>((resolve) => {
    execFile('git', args, { cwd, timeout: GIT_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' }, (error, stdout) =>
      resolve(error && !stdout ? '' : stdout),
    )
  })

async function gitContext(cwd: string, level: 'summary' | 'patch', maxChars: number): Promise<string> {
  if (!(await git(cwd, ['rev-parse', '--is-inside-work-tree'])).trim()) return '(not a git repository)'
  const [status, stat] = await Promise.all([git(cwd, ['status', '--porcelain=v1', '-b']), git(cwd, ['diff', '--stat', 'HEAD'])])
  const summary = `${status.trim()}\n${stat.trim()}`.trim()
  if (level === 'summary') return summary.slice(0, maxChars)
  const patch = await git(cwd, ['diff', 'HEAD'])
  const room = Math.max(0, maxChars - summary.length - 1)
  return `${summary}\n${patch.length > room ? `${patch.slice(0, room)}\n… patch cut at ${maxChars} characters` : patch}`.trim()
}

async function projectRules(cwd: string): Promise<{ origin: string; text: string }[]> {
  const found: { origin: string; text: string }[] = []
  let total = 0
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    const text = await readFile(/* turbopackIgnore: true */ path.join(/* turbopackIgnore: true */ cwd, name), 'utf8').catch(() => null)
    if (!text?.trim()) continue
    const room = Math.min(RULES_FILE_MAX, RULES_TOTAL_MAX - total)
    if (room <= 0) break
    found.push({ origin: name, text: text.length > room ? `${text.slice(0, room)}\n… cut` : text })
    total += Math.min(text.length, room)
  }
  return found
}

export type AdvisorLedgerEntry =
  | {
      type: 'consultation'
      at: number
      adviceId: string
      session: string
      cwd: string
      trigger: AdvisorTrigger
      advisor: string
      asking?: string
      followUp?: boolean
      ms: number
      verdictSound: boolean
    }
  | { type: 'outcome'; at: number; adviceId: string; adopted: boolean; validationPassed?: boolean }

async function appendLedger(directory: string, entry: AdvisorLedgerEntry): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const file = path.join(directory, 'ledger.jsonl')
  await appendFile(file, `${JSON.stringify(entry)}\n`, { mode: 0o600 })
  // Capped like the original: past the limit the older half is dropped.
  if ((await stat(file)).size > LEDGER_MAX_BYTES) {
    const lines = (await readFile(file, 'utf8')).split('\n').filter(Boolean)
    await writeFile(file, `${lines.slice(Math.floor(lines.length / 2)).join('\n')}\n`, { mode: 0o600 })
  }
}

export async function readAdvisorLedger(directory = defaultAdvisorDirectory()): Promise<AdvisorLedgerEntry[]> {
  const text = await readFile(path.join(directory, 'ledger.jsonl'), 'utf8').catch(() => '')
  return text
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as AdvisorLedgerEntry]
      } catch {
        return []
      }
    })
}

const productionDeps = (): AdvisorDeps => ({
  readConfig: () => readAdvisorConfig(),
  call: callAdvisorModel,
  async readSession(session) {
    const { readViewSessionInfo } = await import('../sessionReads')
    const info = await readViewSessionInfo(session.sessionId, session.provider)
    return info ? { cwd: info.cwd, model: info.currentModel } : null
  },
  async readMessages(session) {
    const { listViewSessionMessages } = await import('../sessionReads')
    return listViewSessionMessages(session.sessionId, { limit: 400, offset: 0, tail: true }, session.provider)
  },
  git: gitContext,
  rules: projectRules,
  directory: defaultAdvisorDirectory,
})

const sound = (text: string) => /^\s*Verdict:\s*sound\b/i.test(text)

export function createAdvisorService(overrides: Partial<AdvisorDeps> = {}) {
  const deps: AdvisorDeps = { ...productionDeps(), ...overrides }
  const budget = new AdvisorBudget()
  const followUps = new FollowUpStore()
  const loops = new LoopDetector()
  const firedGates = new Set<string>()

  async function ask(args: AdvisorAskArgs, caller: AdvisorCaller_, signal: AbortSignal, trigger: AdvisorTrigger = 'tool'): Promise<AdvisorResult> {
    const config = await deps.readConfig()
    const info = caller.session ? await deps.readSession(caller.session).catch(() => null) : null
    const cwd = caller.cwd ?? info?.cwd
    if (!cwd) throw new Error('No project directory is known for this call.')
    const sessionKey = caller.session ? `${caller.session.provider}:${caller.session.sessionId}` : `cwd:${cwd}`
    const asking = caller.session ? { provider: caller.session.provider as string, model: info?.model ?? null } : null
    const advisor: AdvisorModelRef = config.advisor ?? defaultAdvisorFor(caller.session?.provider)

    const prior = args.followUpTo ? followUps.take(args.followUpTo, sessionKey, cwd) : null
    if (prior && 'error' in prior) throw new Error(prior.error)
    if (args.followUpTo && !args.question?.trim()) throw new Error('A follow-up needs a question.')

    const skip = advisorSkipReason(config, asking, advisor)
    if (skip) return { text: `Advisor skipped: ${skip}`, skipped: true }
    const limit = config.simpleMode ? null : config.maxCallsPerSession
    if (!budget.reserve(sessionKey, limit))
      return {
        text: `Advisor skipped: this session has used its ${limit} advisor calls. Carry on without, or raise the limit in the Advisor settings.`,
        skipped: true,
      }

    // Asking is the way out of a loop: the count starts again whatever the answer.
    loops.reset(sessionKey)
    const started = Date.now()
    try {
      let prompt: string
      if (prior && 'entry' in prior) {
        // Only the question is new: the payload the first call sent is reused as it was, redaction included.
        const question = neutralize(config.redactSecrets ? redactSecrets(args.question!.trim()) : args.question!.trim())
        prompt = `${prior.entry.prompt}\n\n<previous_advice>\n${neutralize(prior.entry.advice)}\n</previous_advice>\n\n<question>\n${question}\n</question>`
      } else {
        const level =
          config.gitContext === 'none'
            ? null
            : args.gitContext === 'none' || args.gitContext === 'summary' || args.gitContext === 'patch'
              ? args.gitContext
              : config.gitContext
        // The agent may ask for less than the person allows, never more.
        const order = { none: 0, summary: 1, patch: 2 } as const
        const effective = level && order[level] > order[config.gitContext] ? config.gitContext : level
        const [messages, gitText, rules] = await Promise.all([
          caller.session ? deps.readMessages(caller.session).catch(() => null) : Promise.resolve(null),
          effective && effective !== 'none' ? deps.git(cwd, effective, config.gitContextMaxChars) : Promise.resolve(undefined),
          config.rulesContext ? deps.rules(cwd) : Promise.resolve([]),
        ])
        prompt = buildAdvisorPrompt({ config, messages, question: args.question, draft: args.draft, gitContext: gitText, rules, cwd }).prompt
      }
      const answer = await callWithFallback(advisor, config.fallback, prompt, signal, deps.call)
      budget.commit(sessionKey)
      const adviceId = randomUUID().slice(0, 12)
      followUps.put({ adviceId, sessionKey, cwd, prompt, advice: answer.text, chain: prior && 'entry' in prior ? prior.entry.chain + 1 : 0 })
      await appendLedger(deps.directory(), {
        type: 'consultation',
        at: Date.now(),
        adviceId,
        session: sessionKey,
        cwd,
        trigger,
        advisor: modelRefKey(answer),
        ...(asking?.model ? { asking: modelRefKey({ provider: asking.provider, model: asking.model }) } : {}),
        ...(prior ? { followUp: true } : {}),
        ms: Date.now() - started,
        verdictSound: sound(answer.text),
      }).catch(() => {})
      const left = budget.remaining(sessionKey, limit)
      return {
        adviceId,
        text: `${answer.text}\n\n— advice ${adviceId} from ${modelRefKey(answer)}${left === null ? '' : ` · ${left} advisor call${left === 1 ? '' : 's'} left this session`}`,
      }
    } catch (error) {
      budget.release(sessionKey)
      throw error
    }
  }

  return {
    ask,
    budget,
    followUps,
    loops,
    /** The person sent a new turn in this session. */
    noteUserTurn(sessionKey: string) {
      followUps.clearSession(sessionKey)
      loops.reset(sessionKey)
    },
    /**
     * The loop gate: a hold message for a tool call repeated `loopThreshold` times in a row, or null. Advising holds the
     * call once per streak (the retry goes through); blocking holds every repeat until something else is done.
     */
    async checkLoop(sessionKey: string, toolName: string, input: unknown): Promise<string | null> {
      const config = await deps.readConfig()
      if (config.simpleMode || !config.loopGate) return null
      const count = loops.record(sessionKey, toolName, input)
      if (count < config.loopThreshold || (!config.blockOnLoop && count !== config.loopThreshold)) return null
      return loopReason(toolName, count, config.blockOnLoop)
    },
    /** The gate worth consulting after a settled turn, or null. A trigger fires once, and never inside a plugin follow-up. */
    async pendingGate(messages: () => Promise<Parameters<typeof detectGate>[0]>, followUpsSoFar: number): Promise<GateHit | null> {
      if (followUpsSoFar > 0) return null
      const config = await deps.readConfig()
      if (config.simpleMode || !(config.planGate || config.failureGate || config.completionGate)) return null
      const hit = detectGate(await messages(), config)
      if (!hit || firedGates.has(hit.key)) return null
      firedGates.add(hit.key)
      while (firedGates.size > 500) firedGates.delete(firedGates.values().next().value!)
      return hit
    },
    async recordOutcome(adviceId: string, adopted: boolean, validationPassed?: boolean): Promise<string> {
      if (!(await deps.readConfig()).outcomeLogging) return 'Outcome logging is off, so nothing was recorded.'
      const known = (await readAdvisorLedger(deps.directory())).some((entry) => entry.type === 'consultation' && entry.adviceId === adviceId)
      if (!known) throw new Error('No advice with that id.')
      await appendLedger(deps.directory(), {
        type: 'outcome',
        at: Date.now(),
        adviceId,
        adopted,
        ...(validationPassed === undefined ? {} : { validationPassed }),
      })
      return 'Recorded.'
    },
  }
}

/** The primary advisor, then the fallback once for a provider failure. A cancel or an unsupported advisor is not retried. */
async function callWithFallback(primary: AdvisorModelRef, fallback: AdvisorModelRef | null, prompt: string, signal: AbortSignal, call: AdvisorCaller) {
  try {
    return await call(primary, prompt, signal)
  } catch (error) {
    if (signal.aborted || !fallback || modelRefKey(fallback) === modelRefKey(primary)) throw error
    try {
      return await call(fallback, prompt, signal)
    } catch (second) {
      throw new Error(`${(error as Error).message} Fallback ${modelRefKey(fallback)} also failed: ${(second as Error).message}`)
    }
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __brumbyAdvisor: ReturnType<typeof createAdvisorService> | undefined
}

/** One per process, surviving a Next dev reload, so the budget and follow-ups outlive the module. */
export const nativeAdvisor = () => (globalThis.__brumbyAdvisor ??= createAdvisorService())
