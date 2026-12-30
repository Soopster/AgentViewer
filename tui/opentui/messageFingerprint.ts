import type { ThreadedMessage } from '../../lib/threading'
import type { SessionMessage } from '../../lib/types'
import { compactStableFingerprint } from '../../lib/compactFingerprint'

const SEPARATOR = '\x1f'
const sessionMessageFingerprintCache = new WeakMap<SessionMessage, string>()
const threadedMessageFingerprintCache = new WeakMap<ThreadedMessage, string>()
type SessionMessageSequenceCacheEntry = {
  full?: SequenceState
  durable?: SequenceState
}
const sessionMessageSequenceCache = new WeakMap<SessionMessage[], SessionMessageSequenceCacheEntry>()

export type SessionMessageSequenceSummary = {
  count: number
  lastFingerprint: string | null
  sequenceFingerprint: string
}

export function sessionMessageFingerprint(message: SessionMessage | undefined): string {
  if (!message) return ''
  const cached = sessionMessageFingerprintCache.get(message)
  if (cached !== undefined) return cached
  const fingerprint = computeFingerprint(message)
  sessionMessageFingerprintCache.set(message, fingerprint)
  return fingerprint
}

function computeFingerprint(message: SessionMessage) {
  return [
    message.provider ?? '',
    message.type,
    message.uuid,
    message.timestamp ?? '',
    message.turnId ?? '',
    message.origin?.kind ?? '',
    compactStableFingerprint(message.message),
  ].join(SEPARATOR)
}

/** Structural equality with the same notion of "same" as
 *  compactStableFingerprint: key order, array length, `-0`, and an explicit
 *  `undefined` all count. Strings compare natively, so nothing is hashed. */
export function sameFingerprintedValue(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  // Deeper than any transcript payload: answer "changed" rather than recurse
  // into a cycle. A false negative only costs a re-thread.
  if (depth > 64) return false
  const aIsArray = Array.isArray(a)
  if (aIsArray !== Array.isArray(b)) return false
  if (aIsArray) {
    const left = a as unknown[]
    const right = b as unknown[]
    if (left.length !== right.length) return false
    for (let i = 0; i < left.length; i++) {
      if (!sameFingerprintedValue(left[i], right[i], depth + 1)) return false
    }
    return true
  }
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
  }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)
  const otherKeys = Object.keys(right)
  if (keys.length !== otherKeys.length) return false
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]
    if (key !== otherKeys[i]) return false
    if (!sameFingerprintedValue(left[key], right[key], depth + 1)) return false
  }
  return true
}

/** Whether two messages would share a sessionMessageFingerprint, decided by
 *  comparing them rather than hashing them. A live poll re-reads the transcript
 *  into fresh objects and asks this of every message; fingerprinting those
 *  objects hashed the whole session every two seconds (85ms of 114ms per poll
 *  on a 900-message session) to learn that all but the last were unchanged. */
export function sameSessionMessageContent(message: SessionMessage | undefined, previous: SessionMessage | undefined): boolean {
  if (message === previous) return true
  if (!message || !previous) return false
  return (
    (message.provider ?? '') === (previous.provider ?? '') &&
    message.type === previous.type &&
    message.uuid === previous.uuid &&
    (message.timestamp ?? '') === (previous.timestamp ?? '') &&
    (message.turnId ?? '') === (previous.turnId ?? '') &&
    (message.origin?.kind ?? '') === (previous.origin?.kind ?? '') &&
    sameFingerprintedValue(message.message, previous.message, 0)
  )
}

// Hash a message sequence to a fixed-size value instead of joining every
// fingerprint into one transcript-sized string. Two independent 32-bit lanes,
// plus the message count and last fingerprint at call sites, make accidental
// equality vanishingly unlikely while avoiding a large temporary allocation on
// every detail poll. The array-level caches are effective because the worker
// client deliberately preserves array identity for unchanged transcripts.
function updateSequenceHash(hash: number, value: string, multiplier: number): number {
  let next = hash
  for (let i = 0; i < value.length; i++) {
    next = Math.imul(next ^ value.charCodeAt(i), multiplier)
  }
  return Math.imul(next ^ 0x1f, multiplier)
}

type SequenceState = {
  summary: SessionMessageSequenceSummary
  hashA: number
  hashB: number
  length: number
  lastUser: number
  lastAssistant: number
  hasEphemeral: boolean
}

// Keep only scalar state. A streaming append must never retain earlier arrays.
function fingerprintSequence(
  messages: SessionMessage[],
  durableOnly: boolean,
  seed?: SequenceState,
  start = seed?.length ?? 0,
  end = messages.length,
): SequenceState {
  let count = seed?.summary.count ?? 0
  let lastFingerprint = seed?.summary.lastFingerprint ?? null
  let hashA = seed?.hashA ?? 0x811c9dc5
  let hashB = seed?.hashB ?? 0x9e3779b9
  let lastUser = seed?.lastUser ?? -1
  let lastAssistant = seed?.lastAssistant ?? -1
  let hasEphemeral = seed?.hasEphemeral ?? false
  for (let index = start; index < end; index++) {
    const message = messages[index]!
    if (message.ephemeral === true) {
      hasEphemeral = true
      if (durableOnly) continue
    }
    if (message.type === 'user') lastUser = count
    if (message.type === 'assistant') lastAssistant = count
    const fingerprint = sessionMessageFingerprintCache.get(message) ?? computeFingerprint(message)
    count++
    lastFingerprint = fingerprint
    hashA = updateSequenceHash(hashA, fingerprint, 0x01000193)
    hashB = updateSequenceHash(hashB, fingerprint, 0x5bd1e995)
  }
  return {
    summary: {
      count,
      lastFingerprint,
      sequenceFingerprint: `${count}:${(hashA >>> 0).toString(16)}:${(hashB >>> 0).toString(16)}`,
    },
    hashA,
    hashB,
    lastUser,
    lastAssistant,
    length: (seed?.length ?? 0) + end - start,
    hasEphemeral,
  }
}

// Only the delivery decoder knows the exact worker-verified shared prefix.
// Edits and truncations deliberately take the ordinary full scan.
export function seedAppendedMessages(previous: SessionMessage[] | undefined, messages: SessionMessage[], prefix: number) {
  if (!previous || previous.length !== prefix || messages.length <= prefix) return
  const cached = sessionMessageSequenceCache.get(previous)
  if (cached) sessionMessageSequenceCache.set(messages, { ...cached })
}

function sequence(messages: SessionMessage[], kind: 'durable' | 'full') {
  const entry = sessionMessageSequenceCache.get(messages) ?? {}
  const cached = entry[kind]
  if (cached?.length === messages.length) return cached
  const next = fingerprintSequence(messages, kind === 'durable', cached)
  entry[kind] = next
  if (!next.hasEphemeral) entry.full = entry.durable = next
  sessionMessageSequenceCache.set(messages, entry)
  return next
}

export function sessionMessageSequenceFingerprint(messages: SessionMessage[]): string {
  return sequence(messages, 'full').summary.sequenceFingerprint
}

export function summarizeDurableSessionMessages(messages: SessionMessage[]): SessionMessageSequenceSummary {
  return sequence(messages, 'durable').summary
}

// A scalar checkpoint travels with a paged delivery. The live overlay can
// reconcile an arbitrary baseline without opening source pages or retaining
// an array of per-message fingerprints in the renderer.
export function durableCheckpoint(messages: SessionMessage[]) {
  return sequence(messages, 'durable')
}

export function advanceDurableCheckpoint(seed: SequenceState, rows: SessionMessage[], start: number) {
  return fingerprintSequence(rows, true, seed, start)
}

// Fold exactly the surviving slice of each document piece. An edited page
// may have both a discarded prefix and a discarded suffix.
export function checkpointRange(rows: SessionMessage[], kind: 'durable' | 'full', start: number, count: number, seed?: SequenceState) {
  if (!seed && start === 0 && count === rows.length) return sequence(rows, kind)
  return fingerprintSequence(rows, kind === 'durable', seed, start, start + count)
}

export function installDurableCheckpoint(messages: SessionMessage[], state: SequenceState) {
  if (state.length !== messages.length) return
  sessionMessageSequenceCache.set(messages, state.hasEphemeral ? { durable: state } : { durable: state, full: state })
}

export function persistedTurnProgress(messages: SessionMessage[] | SequenceState, baseline: number) {
  const { summary, lastUser, lastAssistant } = Array.isArray(messages) ? durableCheckpoint(messages) : messages
  const added = summary.count - baseline
  // A provider can replace the last streaming assistant in place. A user
  // echo, on the other hand, requires a genuinely new durable user row.
  const assistant = lastAssistant >= (added > 0 ? baseline : Math.max(0, baseline - 1))
  return { summary, assistant, user: added > 0 && lastUser >= baseline, settled: assistant || added >= 2 }
}

export function durableTailStart(messages: SessionMessage[], baseline: number) {
  let remaining = summarizeDurableSessionMessages(messages).count - baseline
  let start = messages.length
  while (remaining > 0 && start > 0) {
    if (messages[--start]!.ephemeral !== true) remaining--
  }
  return start
}

/** The format client only needs to compare adjacent deliveries. Unlike a
 * cache key, equality does not require hashing every string in both arrays. */
export function sameThreadedMessage(next: ThreadedMessage, prev: ThreadedMessage): boolean {
  return (
    next === prev ||
    (next.uuid === prev.uuid &&
      next.role === prev.role &&
      (next.provider ?? '') === (prev.provider ?? '') &&
      (next.timestamp ?? '') === (prev.timestamp ?? '') &&
      (next.origin?.kind ?? '') === (prev.origin?.kind ?? '') &&
      sameFingerprintedValue(next.usage ?? null, prev.usage ?? null, 0) &&
      sameFingerprintedValue(next.blocks, prev.blocks, 0))
  )
}

export function threadedMessageFingerprint(message: ThreadedMessage | undefined): string {
  if (!message) return ''
  const cached = threadedMessageFingerprintCache.get(message)
  if (cached !== undefined) return cached
  const fingerprint = [
    message.provider ?? '',
    message.role,
    message.uuid,
    message.timestamp ?? '',
    message.origin?.kind ?? '',
    compactStableFingerprint(message.usage ?? null),
    compactStableFingerprint(message.blocks),
  ].join(SEPARATOR)
  threadedMessageFingerprintCache.set(message, fingerprint)
  return fingerprint
}
