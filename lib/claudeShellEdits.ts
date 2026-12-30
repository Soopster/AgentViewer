// The diffs of files a Claude session changed from the shell. getSessionMessages()
// drops the sidecar that carries them, so they are read from the entries the SDK
// hands to a session store. That is a second pass over the transcript, so each
// Bash call is looked up once, and only when it could have written something and
// no turn running here has said what it did.
import { getSessionMessages } from '@anthropic-ai/claude-agent-sdk'
import { claudeBulkRead } from './claudeBulkReads'
import { claudeSessionOptions } from './claudeSessionFolder'
import { keepShellEdits, knownShellEdits, shellEditKey as sessionKey, shellEditSessions } from './claudeShellEditNotes'
import { registerProviderDiagnostics } from './providerDiagnostics'
import { readShellFileChanges, type ShellFileChanges } from './shellFileChanges'
import { summarizeShellCommand } from './shellSummary'
import type { ApiMessage, ContentBlock, SessionMessage, ToolResultBlock } from './types'

type Entry = Record<string, unknown>
export type ReadEntries = (sessionId: string, includeSubagents: boolean, visit: (entry: Entry) => void) => Promise<void>

// A pass reads the transcript from its start, so in a long session one per finished command is most of
// what following a running turn costs. While the turn runs, passes wait in proportion to the last one.
// Another read always follows then; the end of the turn is looked up at once.
const IDLE_PER_PASS = 20
const MAX_WAIT_MS = 15_000
// In a transcript this slow to pass over, those passes cost more than everything else put together.
// It gets one a minute, and the end of the turn, which a line of text between two commands
// looks just like, waits as commands do elsewhere.
const LONG_PASS_MS = 100
const LONG_WAIT_MS = 60_000
/** `notBefore`: while tools run; `endNotBefore`: once they seem to be done. */
type Pace = { notBefore: number; endNotBefore: number; due: number; owed: boolean }
const paces = new Map<string, Pace>()

// Transcripts returned before their first pass, to a reader that will ask again.
const postponed = new WeakSet<SessionMessage[]>()
export const claudeShellEditsPostponed = (messages: SessionMessage[]) => postponed.has(messages)
/** Below this a pass takes a few tens of milliseconds and belongs to the read. */
export const LONG_TRANSCRIPT_BYTES = 16_000_000

/** The last read left out diffs, so it must not be kept as the finished transcript. */
export const claudeShellEditsOwed = (sessionId: string) => paces.get(sessionKey(sessionId))?.owed === true
/** ...and they may be looked up now, though the transcript has not changed. */
export function claudeShellEditsDue(sessionId: string, now = performance.now()): boolean {
  const pace = paces.get(sessionKey(sessionId))
  return pace?.owed === true && now >= pace.due
}

export const readClaudeEntries: ReadEntries = async (sessionId, includeSubagents, visit) => {
  const { sessionStore } = claudeSessionOptions(sessionId)
  if (sessionStore) {
    // The store is the transcript here; the SDK names the key when it loads.
    await getSessionMessages(sessionId, {
      sessionStore: {
        append: async () => {},
        load: async (key) => {
          const entries = await sessionStore.load(key)
          for (const entry of entries ?? []) visit(entry as unknown as Entry)
          return entries
        },
      },
    })
    return
  }
  for (const report of await claudeBulkRead('shellReports', { sessionId, includeSubagents })) visit(report)
}

function blocksOf(message: SessionMessage): ContentBlock[] {
  const content = message.type === 'system' ? undefined : (message.message as ApiMessage | undefined)?.content
  return Array.isArray(content) ? content : []
}

/** Whether a turn is in the middle of its tool calls. */
function betweenTools(messages: SessionMessage[]): boolean {
  const last = messages.findLast((message) => message.type !== 'system' && !message.origin?.kind.startsWith('subagent:'))
  return last !== undefined && blocksOf(last).some((block) => block.type === 'tool_use' || block.type === 'tool_result')
}

/** Only a command made entirely of lookups is skipped; anything unclear is looked up. */
function onlyReads(command: unknown): boolean {
  if (typeof command !== 'string' || /\b(?:find|tee|xargs|awk|sort)\b/.test(command)) return false
  const summary = summarizeShellCommand(command)
  return summary !== null && summary.verb !== 'Edited'
}

/**
 * `live`: the messages are the session's current end, read again whenever it grows.
 * `postpone`: leave out what has not been looked up yet, because the caller asks again without it.
 */
export async function hydrateClaudeShellEdits(
  sessionId: string,
  messages: SessionMessage[],
  read: ReadEntries = readClaudeEntries,
  live = false,
  postpone = false,
): Promise<SessionMessage[]> {
  const key = sessionKey(sessionId)
  const found = knownShellEdits(key) ?? new Map<string, ShellFileChanges | null>()
  const candidates = new Set<string>()
  for (const message of messages) {
    for (const block of blocksOf(message)) {
      if (block.type !== 'tool_use') continue
      const call = block as { id?: unknown; name?: unknown; input?: { command?: unknown } }
      if (call.name !== 'Bash' || typeof call.id !== 'string' || found.has(call.id)) continue
      if (onlyReads(call.input?.command)) found.set(call.id, null)
      else candidates.add(call.id)
    }
  }
  if (!candidates.size && !found.size) return messages

  const wanted = new Set<string>()
  let inSubagent = false
  for (const message of messages) {
    for (const block of blocksOf(message)) {
      if (block.type !== 'tool_result') continue
      const id = (block as ToolResultBlock).tool_use_id
      if (!candidates.has(id)) continue
      wanted.add(id)
      inSubagent ||= message.origin?.kind.startsWith('subagent:') === true
    }
  }
  const pace = live ? paces.get(key) : undefined
  const started = performance.now()
  const leave = postpone && wanted.size > 0
  const due = pace ? (betweenTools(messages) ? pace.notBefore : pace.endNotBefore) : 0
  const wait = started < due
  if (pace) Object.assign(pace, { due, owed: wait && wanted.size > 0 })
  if (wanted.size && !wait && !leave) {
    const changes = new Map<string, ShellFileChanges>()
    try {
      await read(sessionId, inSubagent, (entry) => {
        const report = entry.toolUseResult as { bashEditDiff?: unknown } | undefined
        if (!report || typeof report !== 'object' || !report.bashEditDiff) return
        const content = (entry.message as { content?: unknown } | undefined)?.content
        const results = Array.isArray(content) ? content.filter((block) => block?.type === 'tool_result') : []
        // The report names no call, so two results in one entry leave it ambiguous.
        const id = results.length === 1 ? results[0].tool_use_id : undefined
        const value = wanted.has(id) ? readShellFileChanges(report) : undefined
        if (value) changes.set(id, value)
      })
      for (const id of wanted) found.set(id, changes.get(id) ?? null)
      if (live) {
        const now = performance.now(),
          took = now - started,
          paced = now + Math.min(MAX_WAIT_MS, took * IDLE_PER_PASS),
          long = took >= LONG_PASS_MS
        paces.set(key, { notBefore: long ? now + LONG_WAIT_MS : paced, endNotBefore: long ? paced : 0, due: 0, owed: false })
      }
    } catch {
      /* The transcript still reads without its diffs; the next read asks again. */
    }
  }
  keepShellEdits(key, found)
  for (const old of paces.keys()) if (!knownShellEdits(old)) paces.delete(old)

  const rows = messages.map((message) => {
    let changed = false
    const content = blocksOf(message).map((block) => {
      const fileChanges = block.type === 'tool_result' ? found.get((block as ToolResultBlock).tool_use_id) : undefined
      if (!fileChanges) return block
      changed = true
      return { ...block, fileChanges }
    })
    return changed ? { ...message, message: { ...(message.message as ApiMessage), content } } : message
  })
  if (leave) postponed.add(rows)
  return rows
}

registerProviderDiagnostics('claude:shellEdits', () => ({ sessions: shellEditSessions() }))
