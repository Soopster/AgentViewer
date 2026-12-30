// What the Advisor panel reads and does, in process. The TUI calls it directly; the web and an attached TUI go through /api/advisor.
import { defaultAdvisorDirectory, readAdvisorConfig, updateAdvisorConfig } from './config'
import { listProposals, proposalChange, takeProposal } from './proposals'
import { nativeAdvisor, readAdvisorLedger, type AdvisorLedgerEntry } from './service'
import { LEGACY_SESSION_PROVIDER } from '../extensions/providers/catalog'
import type { AdvisorHistoryItem, AdvisorService, AdvisorSessionRef, AdvisorStats } from '../plugins/advisor'
import type { AgentProvider } from '../types'

const resolved = (session: AdvisorSessionRef | null): { provider: AgentProvider; sessionId: string } | null =>
  session ? { provider: (session.provider ?? LEGACY_SESSION_PROVIDER) as AgentProvider, sessionId: session.sessionId } : null

const HISTORY_LIMIT = 40

export function advisorStats(ledger: readonly AdvisorLedgerEntry[]): AdvisorStats {
  const outcomes = new Map<string, Extract<AdvisorLedgerEntry, { type: 'outcome' }>>()
  const consultations = ledger.filter((entry): entry is Extract<AdvisorLedgerEntry, { type: 'consultation' }> => entry.type === 'consultation')
  for (const entry of ledger) if (entry.type === 'outcome') outcomes.set(entry.adviceId, entry)
  const stats: AdvisorStats = {
    consultations: consultations.length,
    sound: consultations.filter((entry) => entry.verdictSound).length,
    adopted: 0,
    rejected: 0,
    validated: { adopted: { passed: 0, total: 0 }, rejected: { passed: 0, total: 0 } },
  }
  for (const outcome of outcomes.values()) {
    const bucket = outcome.adopted ? 'adopted' : 'rejected'
    stats[bucket]++
    if (outcome.validationPassed !== undefined) {
      stats.validated[bucket].total++
      if (outcome.validationPassed) stats.validated[bucket].passed++
    }
  }
  return stats
}

export function advisorHistory(ledger: readonly AdvisorLedgerEntry[]): AdvisorHistoryItem[] {
  const outcomes = new Map<string, { adopted: boolean; validationPassed?: boolean }>()
  for (const entry of ledger)
    if (entry.type === 'outcome')
      outcomes.set(entry.adviceId, { adopted: entry.adopted, ...(entry.validationPassed === undefined ? {} : { validationPassed: entry.validationPassed }) })
  return ledger
    .flatMap((entry) =>
      entry.type === 'consultation'
        ? [
            {
              adviceId: entry.adviceId,
              at: entry.at,
              advisor: entry.advisor,
              ...(entry.asking ? { asking: entry.asking } : {}),
              trigger: entry.trigger,
              followUp: entry.followUp === true,
              ms: entry.ms,
              sound: entry.verdictSound,
              ...(outcomes.has(entry.adviceId) ? { outcome: outcomes.get(entry.adviceId)! } : {}),
            },
          ]
        : [],
    )
    .reverse()
    .slice(0, HISTORY_LIMIT)
}

export const nativeAdvisorPanel: AdvisorService = {
  async read(session) {
    const [config, ledger, proposals] = await Promise.all([readAdvisorConfig(), readAdvisorLedger(), listProposals(defaultAdvisorDirectory())])
    const ref = resolved(session)
    const remaining = ref
      ? nativeAdvisor().budget.remaining(`${ref.provider}:${ref.sessionId}`, config.simpleMode ? null : config.maxCallsPerSession)
      : undefined
    return {
      config,
      history: advisorHistory(ledger),
      stats: advisorStats(ledger),
      remaining,
      proposals: proposals.map(({ id, at, setting, value, reason }) => ({ id, at, setting, value, reason })),
    }
  },
  configure: (change) => updateAdvisorConfig(change),
  async resolve(id, accept) {
    const proposal = await takeProposal(defaultAdvisorDirectory(), id)
    if (!proposal) throw new Error('That suggestion is gone or expired.')
    if (!accept) return readAdvisorConfig()
    const parsed = proposalChange(proposal.setting, proposal.value)
    if ('error' in parsed) throw new Error(parsed.error)
    return updateAdvisorConfig(parsed.change)
  },
  async ask(input, signal) {
    const result = await nativeAdvisor().ask(
      { ...(input.question?.trim() ? { question: input.question.trim() } : {}) },
      { cwd: input.cwd, ...(resolved(input.session) ? { session: resolved(input.session)! } : {}) },
      signal ?? new AbortController().signal,
      'manual',
    )
    return { text: result.text, ...(result.adviceId ? { adviceId: result.adviceId } : {}), ...(result.skipped ? { skipped: true } : {}) }
  },
}
