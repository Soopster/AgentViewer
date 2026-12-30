// Correction Memory: find pushback, learn it into rules, show the rules to later turns, and count whether they work.
import { createHash } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import type { ModelAsk } from '../plugins/modelService'
import { isPluginEnabled } from '../plugins/enablement'
import type { PluginAfterTurnContext, PluginBeforeSteerContext, PluginBeforeTurnContext } from '../plugins/behavior'
import type { SessionMessage } from '../types'
import type { IndexedPromptExchange } from '../session-index/corrections'
import { persistedSessionKey } from '../session-index/identity'
import { CANDIDATE_THRESHOLD, correctionText, isInterruptMarker, scoreCorrection } from './detect'
import { CORRECTIONS_TAG, matchRule, ruleInScope, ruleKey, selectRules } from './cluster'
import { EXTRACT_BATCH, extractCorrections, type ExtractedCorrection } from './extract'
import { correctionsStore, RULE_LIMIT, type CorrectionsState, type CorrectionsStore } from './store'
import {
  evidenceSessions,
  ruleHealth,
  type CorrectionCandidate,
  type CorrectionOperation,
  type CorrectionRule,
  type CorrectionsService,
  type CorrectionsSnapshot,
} from './types'

/** Candidates a single mining run examines, so one run's cost is bounded however large the backlog. */
export const MINE_MAX_PER_RUN = 100
/** Index rows read per scan. */
const SCAN_LIMIT = 2000

export type CorrectionsDeps = {
  store?: CorrectionsStore
  ask?: ModelAsk
  readExchanges?: (afterRowId: number, limit: number) => Promise<IndexedPromptExchange[]>
  repoRoot?: (cwd: string) => Promise<string | null>
  promote?: (cwd: string, rule: CorrectionRule) => Promise<string>
  enabled?: () => boolean
  now?: () => number
}

export const candidateId = (sessionKey: string, uuid: string): string => createHash('sha256').update(`${sessionKey}\u0000${uuid}`).digest('hex').slice(0, 32)

const roots = new Map<string, string | null>()
async function defaultRepoRoot(cwd: string): Promise<string | null> {
  const cached = roots.get(cwd)
  if (cached !== undefined) return cached
  let root: string | null = null
  try {
    const { findRepoRoot } = await import('../worktreeTasks')
    root = await findRepoRoot(await realpath(cwd))
  } catch {
    root = null
  }
  if (roots.size > 1000) roots.clear()
  roots.set(cwd, root)
  return root
}

async function defaultPromote(cwd: string, rule: CorrectionRule): Promise<string> {
  const { nativeInstructionsManager } = await import('../instructions-manager/service')
  const snapshot = await nativeInstructionsManager.scan(cwd)
  const candidates = snapshot.files.filter((file) => file.scope === 'project' && file.writable && !file.linked && /(^|\/)(CLAUDE|AGENTS)\.md$/.test(file.path))
  const target =
    candidates.find((file) => file.exists && file.path.endsWith('CLAUDE.md')) ??
    candidates.find((file) => file.exists) ??
    candidates.find((file) => file.path.endsWith('CLAUDE.md')) ??
    candidates[0]
  if (!target) throw new Error('No writable CLAUDE.md or AGENTS.md was found for this project')
  const current = await nativeInstructionsManager.read(cwd, target.path)
  const heading = '## Learned corrections'
  const line = `- ${rule.text}`
  const text = current.text.includes(heading)
    ? current.text.replace(heading, `${heading}\n\n${line}`).replace(`${line}\n\n-`, `${line}\n-`)
    : `${current.text.replace(/\s*$/, '')}${current.text.trim() ? '\n\n' : ''}${heading}\n\n${line}\n`
  const change = { path: target.path, text, expectedHash: current.hash }
  const preview = await nativeInstructionsManager.preview(cwd, change)
  await nativeInstructionsManager.apply(cwd, crypto.randomUUID(), preview.hash, preview.change, true)
  return target.path
}

const defaultEnabled = () => isPluginEnabled('corrections')

const HEALTH_ORDER = { 'not-working': 0, active: 1, holding: 2, proposed: 3, muted: 4, promoted: 5 } as const

export function createCorrections(deps: CorrectionsDeps = {}) {
  const store = deps.store ?? correctionsStore()
  const now = deps.now ?? Date.now
  const repoRoot = deps.repoRoot ?? defaultRepoRoot
  const enabled = deps.enabled ?? defaultEnabled
  const readExchanges =
    deps.readExchanges ?? (async (after: number, limit: number) => (await import('../sessionPersistence')).readPromptExchanges(after, limit))
  const ask = deps.ask ?? (async (input) => (await import('../plugins/modelService')).askModel(input))
  const promote = deps.promote ?? defaultPromote
  let mining: Promise<CorrectionsSnapshot> | null = null

  const snapshotFor = (state: CorrectionsState, repo: string | null): CorrectionsSnapshot => {
    const at = now()
    const rules = state.rules
      .filter((rule) => ruleInScope(rule, repo))
      .sort((a, b) => HEALTH_ORDER[ruleHealth(a, at)] - HEALTH_ORDER[ruleHealth(b, at)] || b.evidence.length - a.evidence.length || b.updatedAt - a.updatedAt)
    return {
      sequence: state.sequence,
      rules,
      repo,
      pending: state.pending.length,
      examined: state.examined.length,
      lastMinedAt: state.lastMinedAt,
      lastMineError: state.lastMineError,
      mining: mining !== null,
    }
  }
  const known = (state: CorrectionsState, id: string) => state.examined.includes(id) || state.pending.some((item) => item.id === id)

  /** Queue a candidate found by a live hook. Free: no model call. */
  async function note(candidate: CorrectionCandidate): Promise<boolean> {
    if (!enabled()) return false
    const { result } = await store.update((state) => {
      if (known(state, candidate.id)) return false
      state.pending.push(candidate)
      return true
    })
    return result === true
  }

  /** Read prompts the index gained since the last scan and queue the ones that read like pushback. Free. */
  async function scan(): Promise<number> {
    const { indexCursor } = await store.read()
    const exchanges = await readExchanges(indexCursor, SCAN_LIMIT)
    if (!exchanges.length) return 0
    const found: CorrectionCandidate[] = []
    for (const exchange of exchanges) {
      const interrupted = isInterruptMarker(exchange.previousPrompt) && (exchange.previousPromptAt ?? 0) >= (exchange.priorAt ?? 0)
      const { score, signals } = scoreCorrection(exchange.prompt, { followsReply: exchange.prior.trim().length > 0, interrupted })
      if (score < CANDIDATE_THRESHOLD) continue
      found.push({
        id: candidateId(exchange.sessionKey, exchange.uuid),
        sessionKey: exchange.sessionKey,
        provider: exchange.provider,
        sessionId: exchange.sessionId,
        uuid: exchange.uuid,
        repo: exchange.cwd ? await repoRoot(exchange.cwd) : null,
        prompt: exchange.prompt,
        prior: exchange.prior,
        interrupted,
        score,
        signals,
        ts: exchange.timestampMs,
      })
    }
    const newest = exchanges[exchanges.length - 1]!.rowId
    const { result } = await store.update((state) => {
      let added = 0
      for (const candidate of found)
        if (!known(state, candidate.id)) {
          state.pending.push(candidate)
          added++
        }
      state.indexCursor = Math.max(state.indexCursor, newest)
      return added
    })
    return result || 0
  }

  /** Fold one batch's answers into the rules. Exported through the instance for the smoke. */
  function apply(state: CorrectionsState, batch: readonly CorrectionCandidate[], answers: readonly ExtractedCorrection[]) {
    const at = now(),
      byId = new Map(batch.map((candidate) => [candidate.id, candidate]))
    for (const answer of answers) {
      const candidate = byId.get(answer.candidateId)
      if (!candidate || !answer.isCorrection) continue
      const evidence = {
        candidateId: candidate.id,
        provider: candidate.provider,
        ...(candidate.providerInstanceId ? { providerInstanceId: candidate.providerInstanceId } : {}),
        sessionId: candidate.sessionId,
        sessionKey: candidate.sessionKey,
        uuid: candidate.uuid,
        excerpt: correctionText(candidate.prompt).slice(0, 300),
        ts: candidate.ts,
      }
      const repo = answer.scope === 'global' ? null : candidate.repo
      const rule = matchRule(
        state.rules.filter((item) => item.status !== 'promoted'),
        { text: answer.rule, appliesWhen: answer.appliesWhen, repo: candidate.repo },
      )
      if (rule) {
        if (rule.evidence.some((item) => item.candidateId === candidate.id)) continue
        // After a rule is live, being corrected for it again is the measurement: did the session see the rule?
        if (rule.status === 'active' && rule.activatedAt !== undefined && candidate.ts > rule.activatedAt) {
          const shown = (state.injected[candidate.sessionKey] ?? []).includes(rule.id)
          if (shown) rule.recurrences.injected++
          else rule.recurrences.notInjected++
          rule.lastRecurrenceAt = candidate.ts
          rule.evidence.push({ ...evidence, recurrence: shown ? 'injected' : 'not-injected' })
        } else rule.evidence.push(evidence)
        for (const key of ['keywords', 'paths', 'tools'] as const)
          rule.appliesWhen[key] = [...new Set([...rule.appliesWhen[key], ...answer.appliesWhen[key]])].slice(0, 12)
        // Two separate sessions saying the same thing is what makes a learned rule trustworthy enough to show.
        if (rule.status === 'proposed' && rule.author === 'learned' && evidenceSessions(rule) >= 2) {
          rule.status = 'active'
          rule.activatedAt = at
          rule.version++
        }
        rule.updatedAt = at
      } else if (state.rules.length < RULE_LIMIT) {
        state.rules.push({
          id: crypto.randomUUID(),
          version: 1,
          text: answer.rule,
          appliesWhen: answer.appliesWhen,
          scope: repo === null ? 'global' : 'repo',
          repo,
          status: 'proposed',
          author: 'learned',
          evidence: [evidence],
          createdAt: at,
          updatedAt: at,
          injections: 0,
          recurrences: { injected: 0, notInjected: 0 },
        })
      }
    }
    const done = new Set(batch.map((candidate) => candidate.id))
    state.pending = state.pending.filter((candidate) => !done.has(candidate.id))
    state.examined.push(...done)
  }

  async function runMine(cwd: string, signal?: AbortSignal): Promise<CorrectionsSnapshot> {
    const repo = await repoRoot(cwd)
    try {
      await scan()
      let examined = 0
      while (examined < MINE_MAX_PER_RUN) {
        signal?.throwIfAborted()
        const { pending } = await store.read()
        const batch = [...pending].sort((a, b) => b.score - a.score || b.ts - a.ts).slice(0, Math.min(EXTRACT_BATCH, MINE_MAX_PER_RUN - examined))
        if (!batch.length) break
        const answers = await extractCorrections(batch, ask, signal)
        await store.update((state) => {
          apply(state, batch, answers)
          return true
        })
        examined += batch.length
      }
      const { state } = await store.update((state) => {
        state.lastMinedAt = now()
        delete state.lastMineError
        return true
      })
      return snapshotFor(state, repo)
    } catch (error) {
      if (signal?.aborted) throw error
      const message = error instanceof Error ? error.message : String(error)
      await store
        .update((state) => {
          state.lastMineError = message.slice(0, 300)
          return true
        })
        .catch(() => {})
      throw error
    }
  }

  const service: CorrectionsService = {
    async read(cwd, signal) {
      const repo = await repoRoot(cwd)
      signal?.throwIfAborted()
      // Reading also scans the index (free), so the panel's "waiting" count is current.
      await scan().catch(() => 0)
      return snapshotFor(await store.read(), repo)
    },
    async mine(cwd, signal) {
      if (!enabled()) throw new Error('Correction Memory is disabled')
      mining ??= runMine(cwd, signal).finally(() => {
        mining = null
      })
      return mining
    },
    async mutate(cwd, operation: CorrectionOperation) {
      if (!enabled()) throw new Error('Correction Memory is disabled')
      const repo = await repoRoot(cwd)
      if (operation.type === 'promote') {
        const current = (await store.read()).rules.find((rule) => rule.id === operation.id)
        if (!current || current.version !== operation.expectedVersion) throw new Error('This rule changed. Refresh first.')
        const promotedTo = await promote(cwd, current)
        const { state } = await store.update((state) => {
          const rule = state.rules.find((item) => item.id === operation.id)
          if (!rule) return false
          rule.status = 'promoted'
          rule.promotedTo = promotedTo
          rule.version++
          rule.updatedAt = now()
          return true
        })
        return snapshotFor(state, repo)
      }
      const { state } = await store.update((state) => {
        const index = state.rules.findIndex((rule) => rule.id === operation.id),
          rule = state.rules[index]
        if (!rule || rule.version !== operation.expectedVersion) throw new Error('This rule changed. Refresh first.')
        const at = now()
        if (operation.type === 'delete') {
          state.rules.splice(index, 1)
          return true
        }
        if (operation.type === 'accept') {
          rule.status = 'active'
          rule.activatedAt ??= at
        } else if (operation.type === 'mute') {
          rule.status = operation.muted ? 'muted' : 'active'
          if (!operation.muted) rule.activatedAt ??= at
        } else {
          const text = operation.text.replace(/\s+/g, ' ').trim()
          if (text.length < 8 || text.length > 400) throw new Error('A rule is between 8 and 400 characters')
          rule.text = text
          rule.author = 'person'
          if (operation.scope) {
            rule.scope = operation.scope
            rule.repo = operation.scope === 'global' ? null : (rule.repo ?? repo)
          }
          if (operation.keywords)
            rule.appliesWhen.keywords = operation.keywords
              .map((word) => word.trim())
              .filter(Boolean)
              .slice(0, 12)
        }
        rule.version++
        rule.updatedAt = at
        return true
      })
      return snapshotFor(state, repo)
    },
  }

  /** Rules shown to a session in this process (`id@version`), LRU-bounded like project memory's. */
  const sessions = new Map<string, Set<string>>()
  const SESSION_LIMIT = 500

  /** The message with the rules this turn should see appended, or null when there are none. */
  async function recall(context: PluginBeforeTurnContext): Promise<string | null> {
    const message = context.body.message
    if (!enabled() || typeof message !== 'string' || !message.trim() || message.trimStart().startsWith('/') || message.includes(`<${CORRECTIONS_TAG}>`))
      return null
    const { resolveTurnCwd } = await import('../project-memory/service')
    const cwd = await resolveTurnCwd(context.target, context.body.cwd)
    context.signal.throwIfAborted()
    if (!cwd) return null
    const repo = await repoRoot(cwd)
    let state: CorrectionsState
    try {
      state = await store.read()
    } catch {
      return null
    }
    const key = persistedSessionKey(context.target.provider as never, context.target.sessionId, context.target.providerInstanceId)
    let seen = sessions.get(key)
    const first = !seen || context.body.isPendingSession === true
    if (seen) {
      sessions.delete(key)
      sessions.set(key, seen)
    } else {
      seen = new Set()
      sessions.set(key, seen)
      if (sessions.size > SESSION_LIMIT) sessions.delete(sessions.keys().next().value!)
    }
    const selection = selectRules(state.rules, { repo, message, first, seen })
    if (!selection.rules.length) return null
    for (const rule of selection.rules) seen.add(ruleKey(rule))
    const ids = selection.rules.map((rule) => rule.id)
    // Recorded on disk, not just here: recurrence is judged by whichever process mines later.
    await store
      .update((state) => {
        const shown = new Set(state.injected[key] ?? [])
        ids.forEach((id) => shown.add(id))
        delete state.injected[key]
        state.injected[key] = [...shown]
        for (const rule of state.rules) if (ids.includes(rule.id)) rule.injections++
        return true
      })
      .catch(() => {})
    return `${message}\n\n<${CORRECTIONS_TAG}>\n${selection.text}\n</${CORRECTIONS_TAG}>`
  }

  async function candidateFor(
    target: PluginBeforeTurnContext['target'],
    prompt: { text: string; uuid: string; ts: number },
    prior: string,
    context: { interrupted: boolean; steer: boolean; cwd?: string },
  ): Promise<CorrectionCandidate | null> {
    const { score, signals } = scoreCorrection(prompt.text, { followsReply: prior.trim().length > 0, interrupted: context.interrupted, steer: context.steer })
    if (score < CANDIDATE_THRESHOLD) return null
    const sessionKey = persistedSessionKey(target.provider as never, target.sessionId, target.providerInstanceId)
    let cwd = context.cwd
    if (!cwd) {
      const { resolveTurnCwd } = await import('../project-memory/service')
      cwd = await resolveTurnCwd(target)
    }
    return {
      id: candidateId(sessionKey, prompt.uuid),
      sessionKey,
      provider: target.provider,
      ...(target.providerInstanceId ? { providerInstanceId: target.providerInstanceId } : {}),
      sessionId: target.sessionId,
      uuid: prompt.uuid,
      repo: cwd ? await repoRoot(cwd) : null,
      prompt: prompt.text.slice(0, 1500),
      prior: prior.slice(-1500),
      interrupted: context.interrupted,
      score,
      signals,
      ts: prompt.ts,
    }
  }

  /** afterTurn: the prompt that started the turn just finished, scored against the reply it answered. */
  async function noteTurn(context: PluginAfterTurnContext): Promise<boolean> {
    if (!enabled()) return false
    const exchange = lastExchange(await context.readMessages(60, 'text'))
    if (!exchange) return false
    const candidate = await candidateFor(context.target, exchange.prompt, exchange.prior, { interrupted: exchange.interrupted, steer: false })
    return candidate ? note(candidate) : false
  }

  /** beforeSteer: a message typed into a running turn is a redirect by nature. */
  async function noteSteer(context: PluginBeforeSteerContext): Promise<boolean> {
    if (!enabled() || typeof context.message !== 'string') return false
    const candidate = await candidateFor(
      context.target,
      { text: context.message, uuid: `steer:${createHash('sha256').update(context.message).digest('hex').slice(0, 16)}`, ts: now() },
      '',
      { interrupted: false, steer: true },
    )
    return candidate ? note(candidate) : false
  }

  return { service, scan, note, recall, noteTurn, noteSteer, apply, store, resetSessions: () => sessions.clear() }
}

const textOf = (message: SessionMessage): string => {
  const content = (message.message as { content?: unknown }).content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter((part: { type?: string }) => part?.type === 'text')
    .map((part: { text?: string }) => part.text ?? '')
    .join('\n')
}
const isTypedPrompt = (message: SessionMessage): boolean => {
  if (message.type !== 'user' || message.origin?.kind?.startsWith('subagent') || message.origin?.kind === 'task-notification') return false
  const content = (message.message as { content?: unknown }).content
  return (
    typeof content === 'string' ||
    (Array.isArray(content) &&
      content.some((part: { type?: string }) => part?.type === 'text') &&
      !content.some((part: { type?: string }) => part?.type === 'tool_result'))
  )
}
const timeOf = (message: SessionMessage) => {
  const value = Date.parse(String(message.timestamp ?? ''))
  return Number.isFinite(value) ? value : Date.now()
}

/** The newest typed prompt, the assistant text before it, and whether an interrupt marker sat between them. */
export function lastExchange(
  messages: readonly SessionMessage[],
): { prompt: { text: string; uuid: string; ts: number }; prior: string; interrupted: boolean } | null {
  let promptIndex = -1
  for (let i = messages.length - 1; i >= 0; i--)
    if (isTypedPrompt(messages[i]!) && !isInterruptMarker(textOf(messages[i]!))) {
      promptIndex = i
      break
    }
  if (promptIndex < 0) return null
  const prompt = messages[promptIndex]!
  let prior = '',
    interrupted = false
  for (let i = promptIndex - 1; i >= 0; i--) {
    const message = messages[i]!
    if (message.type === 'user' && isInterruptMarker(textOf(message))) {
      interrupted = true
      continue
    }
    if (message.type === 'assistant') {
      const text = textOf(message)
      if (text.trim()) {
        prior = text
        break
      }
    }
  }
  return { prompt: { text: textOf(prompt), uuid: prompt.uuid, ts: timeOf(prompt) }, prior, interrupted }
}

export const nativeCorrections = createCorrections()
