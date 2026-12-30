// Correction Memory: what a person pushed back on, learned into rules every provider is shown.
// No Node imports: the web view imports these types and helpers.

/** A prompt that reads like pushback on the reply before it. Found lexically; a model decides later whether it is one. */
export type CorrectionCandidate = {
  /** sha256 of sessionKey + uuid: the same prompt seen by the index and by a live hook is one candidate. */
  id: string
  sessionKey: string
  provider: string
  providerInstanceId?: string
  sessionId: string
  uuid: string
  /** Repository root the session worked in; null when it worked outside one. */
  repo: string | null
  prompt: string
  /** The end of the reply the prompt answered. */
  prior: string
  interrupted: boolean
  score: number
  signals: string[]
  ts: number
}

export type CorrectionTrigger = { keywords: string[]; paths: string[]; tools: string[] }

export type CorrectionEvidence = {
  candidateId: string
  provider: string
  providerInstanceId?: string
  sessionId: string
  sessionKey: string
  uuid: string
  excerpt: string
  ts: number
  /** Set when the correction came after the rule was active: whether that session had been shown the rule. */
  recurrence?: 'injected' | 'not-injected'
}

export type CorrectionRuleStatus = 'proposed' | 'active' | 'muted' | 'promoted'

export type CorrectionRule = {
  id: string
  version: number
  text: string
  appliesWhen: CorrectionTrigger
  scope: 'repo' | 'global'
  /** The repository a repo-scoped rule belongs to. */
  repo: string | null
  status: CorrectionRuleStatus
  /** `person` once someone edited it: re-learning never rewrites their text. */
  author: 'learned' | 'person'
  evidence: CorrectionEvidence[]
  createdAt: number
  updatedAt: number
  activatedAt?: number
  /** Turns it was put in front of. */
  injections: number
  recurrences: { injected: number; notInjected: number }
  lastRecurrenceAt?: number
  promotedTo?: string
}

export type CorrectionsSnapshot = {
  sequence: number
  /** Rules for the repository asked about, plus global rules. */
  rules: CorrectionRule[]
  repo: string | null
  /** Candidates found and not yet examined by a model. */
  pending: number
  examined: number
  lastMinedAt?: number
  lastMineError?: string
  mining: boolean
}

export type CorrectionOperation =
  | { type: 'accept'; id: string; expectedVersion: number }
  | { type: 'mute'; id: string; expectedVersion: number; muted: boolean }
  | { type: 'edit'; id: string; expectedVersion: number; text: string; scope?: 'repo' | 'global'; keywords?: string[] }
  | { type: 'delete'; id: string; expectedVersion: number }
  | { type: 'promote'; id: string; expectedVersion: number }

export type CorrectionsService = {
  read(cwd: string, signal?: AbortSignal): Promise<CorrectionsSnapshot>
  mutate(cwd: string, operation: CorrectionOperation, signal?: AbortSignal): Promise<CorrectionsSnapshot>
  /** Examine pending candidates with a model. Spends model usage. */
  mine(cwd: string, signal?: AbortSignal): Promise<CorrectionsSnapshot>
}

/** Sessions that showed the rule and still got corrected for it at least this often: the rule is not working. */
export const NOT_WORKING_RECURRENCES = 2
/** An active rule that has not recurred for this long is holding. */
export const HOLDING_MS = 30 * 24 * 60 * 60 * 1000

export type RuleHealth = 'proposed' | 'active' | 'holding' | 'not-working' | 'muted' | 'promoted'
export function ruleHealth(rule: CorrectionRule, now = Date.now()): RuleHealth {
  if (rule.status !== 'active') return rule.status
  if (rule.recurrences.injected >= NOT_WORKING_RECURRENCES) return 'not-working'
  return now - (rule.lastRecurrenceAt ?? rule.activatedAt ?? rule.createdAt) > HOLDING_MS ? 'holding' : 'active'
}

/** Distinct sessions behind a rule's evidence; two are what make a learned rule active on its own. */
export const evidenceSessions = (rule: Pick<CorrectionRule, 'evidence'>): number => new Set(rule.evidence.map((item) => item.sessionKey)).size

export const HEALTH_LABEL: Record<RuleHealth, string> = {
  proposed: 'proposed',
  active: 'active',
  holding: 'holding',
  'not-working': 'not working',
  muted: 'muted',
  promoted: 'promoted',
}
