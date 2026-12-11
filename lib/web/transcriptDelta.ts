import { createHash } from 'node:crypto'
import type { SessionMessage } from '../types'

// Hash the wire representation, including provider metadata. The immutable
// mapped objects often survive many reads, even when their array changes.
const signatures = new WeakMap<SessionMessage, string>()
function signature(message: SessionMessage) {
  let value = signatures.get(message)
  if (value === undefined) {
    value = createHash('sha256').update(JSON.stringify(message)).digest('base64')
    signatures.set(message, value)
  }
  return value
}

/** Per connection. Retain only hashes of the overlap that the next read
 * will revisit. First reads and cursor resets always send a complete window. */
export function createTranscriptDelta(backfill: number) {
  let start = -1
  let overlap: string[] = []
  return (offset: number, messages: SessionMessage[], reset = false) => {
    const from = Math.max(0, messages.length - backfill)
    const next = messages.slice(from).map(signature)
    let skip = 0
    if (!reset && offset === start && messages.length >= overlap.length) {
      while (skip < overlap.length && overlap[skip] === signature(messages[skip])) skip++
    }
    start = offset + from
    overlap = next
    return skip
  }
}
