// What each Bash call of a Claude session did to files, as far as this process knows
// (lib/claudeShellEdits.ts). A turn that runs here says so in its own stream, which
// saves reading the transcript again for it. No SDK import: the TUI's main isolate
// passes what it hears on to the transcript worker.
import { currentProviderInstanceId } from './providerInstances'
import { readShellFileChanges, type ShellFileChanges } from './shellFileChanges'

/** null: nothing was recorded for the call, or it only reads. */
export type ShellEditNote = { key: string; callId: string; changes: ShellFileChanges | null }
type Notes = { known: Map<string, Map<string, ShellFileChanges | null>>; reporting: Set<string>; listeners: Set<(note: ShellEditNote) => void> }
const store = globalThis as { __claudeShellEditNotes?: Notes }
const notes = (store.__claudeShellEditNotes ??= { known: new Map(), reporting: new Set(), listeners: new Set() })
const MAX_SESSIONS = 8

export const shellEditKey = (sessionId: string) => `${currentProviderInstanceId('claude')}:${sessionId}`
export const knownShellEdits = (key: string) => notes.known.get(key)
export const shellEditSessions = () => notes.known.size

/** Keeps a session's calls, as the newest. */
export function keepShellEdits(key: string, calls: Map<string, ShellFileChanges | null>): void {
  notes.known.delete(key)
  notes.known.set(key, calls)
  while (notes.known.size > MAX_SESSIONS) {
    const oldest = notes.known.keys().next().value!
    notes.known.delete(oldest)
    notes.reporting.delete(oldest)
  }
}

export function applyShellEditNote({ key, callId, changes }: ShellEditNote): void {
  keepShellEdits(key, (notes.known.get(key) ?? new Map()).set(callId, changes))
}

export function onShellEditNote(listener: (note: ShellEditNote) => void): () => void {
  notes.listeners.add(listener)
  return () => {
    notes.listeners.delete(listener)
  }
}

/** Reads one message of a running turn's stream. */
export function noteShellEdit(sessionId: string, message: unknown): void {
  const { type, message: payload, tool_use_result: report } = message as { type?: string; message?: { content?: unknown }; tool_use_result?: unknown }
  if (type !== 'user' || !report || typeof report !== 'object' || !('stdout' in report)) return
  const results = Array.isArray(payload?.content) ? payload.content.filter((block) => block?.type === 'tool_result') : []
  const callId = results.length === 1 ? results[0].tool_use_id : undefined
  if (typeof callId !== 'string') return
  const key = shellEditKey(sessionId)
  const changes = readShellFileChanges(report) ?? null
  // A stream that has never carried a diff may be one that does not: then the transcript is asked.
  if (changes) notes.reporting.add(key)
  else if (!notes.reporting.has(key) || 'bashEditDiff' in report) return
  const note = { key, callId, changes }
  applyShellEditNote(note)
  for (const listener of notes.listeners) listener(note)
}
