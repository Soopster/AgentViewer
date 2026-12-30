// Advisor policy: pure and in-memory, so the rules can be pinned by a smoke without a model or a disk.
import { createHash } from 'node:crypto'
import type { AdvisorConfig, AdvisorModelRef } from './config'

export const modelRefKey = (ref: { provider: string; model?: string | null }): string => `${ref.provider}/${ref.model ?? ''}`

/** Why a consultation must not run, or null. `asking` is the model the session is using, when known. */
export function advisorSkipReason(config: AdvisorConfig, asking: { provider: string; model?: string | null } | null, advisor: AdvisorModelRef): string | null {
  // A non-empty whitelist denies an unknown asking model: the list is a promise about who may consult.
  if (config.executorWhitelist.length > 0 && (!asking?.model || !config.executorWhitelist.includes(modelRefKey(asking)))) {
    return `The asking model${asking?.model ? ` (${modelRefKey(asking)})` : ''} is not on the advisor whitelist.`
  }
  if (config.disableSameModel && asking?.model && advisor.model && asking.provider === advisor.provider && asking.model === advisor.model) {
    return `The advisor is the same model as the one asking (${modelRefKey(asking)}), so a second opinion would add little. Choose another advisor, or turn off "same-model skip".`
  }
  return null
}

/** Per-session call allowance. A call is reserved before it starts and released if it fails, so a failure costs nothing. */
export class AdvisorBudget {
  private readonly used = new Map<string, number>()
  private readonly reserved = new Map<string, number>()
  private static readonly LIMIT = 500
  reserve(sessionKey: string, limit: number | null): boolean {
    if (limit !== null && (this.used.get(sessionKey) ?? 0) + (this.reserved.get(sessionKey) ?? 0) >= limit) return false
    this.reserved.set(sessionKey, (this.reserved.get(sessionKey) ?? 0) + 1)
    return true
  }
  release(sessionKey: string): void {
    this.settle(sessionKey, false)
  }
  commit(sessionKey: string): void {
    this.settle(sessionKey, true)
  }
  private settle(sessionKey: string, spent: boolean): void {
    this.reserved.set(sessionKey, Math.max(0, (this.reserved.get(sessionKey) ?? 0) - 1))
    if (spent) {
      this.used.set(sessionKey, (this.used.get(sessionKey) ?? 0) + 1)
      // Insertion-ordered: the oldest session's count goes first, so the map cannot grow with every session ever seen.
      if (this.used.size > AdvisorBudget.LIMIT) this.used.delete(this.used.keys().next().value!)
    }
  }
  remaining(sessionKey: string, limit: number | null): number | null {
    return limit === null ? null : Math.max(0, limit - (this.used.get(sessionKey) ?? 0) - (this.reserved.get(sessionKey) ?? 0))
  }
  reset(sessionKey: string): void {
    this.used.delete(sessionKey)
    this.reserved.delete(sessionKey)
  }
}

export type FollowUpEntry = { adviceId: string; sessionKey: string; cwd: string; prompt: string; advice: string; chain: number; at: number }
export const FOLLOW_UP_TTL_MS = 5 * 60_000
export const FOLLOW_UP_MAX_CHAIN = 3
export const FOLLOW_UP_MAX_NON_ADVISOR_RESULTS = 3

/** Follow-ups reuse the exact payload the original consultation sent, so they cost one question, not a rebuilt conversation. Never persisted. */
export class FollowUpStore {
  private readonly entries = new Map<string, FollowUpEntry & { sinceAdvisor: number }>()
  constructor(private readonly now: () => number = Date.now) {}
  put(entry: Omit<FollowUpEntry, 'at'>): void {
    this.entries.set(entry.adviceId, { ...entry, at: this.now(), sinceAdvisor: 0 })
    while (this.entries.size > 50) this.entries.delete(this.entries.keys().next().value!)
  }
  /** The payload to extend, or the reason there is none. */
  take(adviceId: string, sessionKey: string, cwd: string): { entry: FollowUpEntry } | { error: string } {
    const entry = this.entries.get(adviceId)
    if (!entry) return { error: 'That advice is no longer available for a follow-up: ask a fresh question.' }
    if (this.now() - entry.at > FOLLOW_UP_TTL_MS) {
      this.entries.delete(adviceId)
      return { error: 'That advice expired (five minutes): ask a fresh question.' }
    }
    if (entry.sessionKey !== sessionKey || entry.cwd !== cwd) return { error: 'That advice belongs to another session or project: ask a fresh question.' }
    if (entry.chain >= FOLLOW_UP_MAX_CHAIN) return { error: `Follow-ups are limited to ${FOLLOW_UP_MAX_CHAIN} in a row: ask a fresh question.` }
    if (entry.sinceAdvisor >= FOLLOW_UP_MAX_NON_ADVISOR_RESULTS) {
      this.entries.delete(adviceId)
      return { error: 'Too much has happened since that advice: ask a fresh question.' }
    }
    return { entry }
  }
  /** A tool that is not the advisor ran in this session. */
  noteOtherToolResult(sessionKey: string): void {
    for (const entry of this.entries.values()) if (entry.sessionKey === sessionKey) entry.sinceAdvisor++
  }
  /** The person sent a new turn. */
  clearSession(sessionKey: string): void {
    for (const [id, entry] of this.entries) if (entry.sessionKey === sessionKey) this.entries.delete(id)
  }
}

/** Consecutive identical calls. A different call, or the advisor being asked, restarts the count. */
export class LoopDetector {
  private readonly last = new Map<string, { signature: string; count: number }>()
  /** The count of this call in a row, this one included. */
  record(sessionKey: string, toolName: string, input: unknown): number {
    const signature = createHash('sha256')
      .update(`${toolName}\u0000${stableJson(input)}`)
      .digest('hex')
    const previous = this.last.get(sessionKey)
    const count = previous?.signature === signature ? previous.count + 1 : 1
    this.last.delete(sessionKey)
    this.last.set(sessionKey, { signature, count })
    if (this.last.size > 500) this.last.delete(this.last.keys().next().value!)
    return count
  }
  reset(sessionKey: string): void {
    this.last.delete(sessionKey)
  }
}

export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.keys(value as object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`)
      .join(',')}}`
  return JSON.stringify(value) ?? 'null'
}

export const REDACTION_MAX_CHARS = 65_536
const SECRET_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/gi,
]
const ASSIGNMENT =
  /\b([A-Za-z0-9_.-]*(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential)[A-Za-z0-9_.-]*)(\s*[:=]\s*)("[^"\n]{4,}"|'[^'\n]{4,}'|[^\s"',;]{4,})/gi

/** Credential-shaped values replaced. A text too large to scan is withheld whole rather than sent unchecked. */
export function redactSecrets(text: string): string {
  if (text.length > REDACTION_MAX_CHARS) return `[${text.length} characters withheld: too large to check for secrets]`
  let result = text
  for (const pattern of SECRET_PATTERNS)
    result = result.replace(pattern, (match, scheme) =>
      typeof scheme === 'string' && /^(bearer|basic)$/i.test(scheme) ? `${scheme} [redacted]` : '[redacted]',
    )
  return result.replace(ASSIGNMENT, (_match, key: string, separator: string) => `${key}${separator}[redacted]`)
}
