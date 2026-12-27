// The diffs of files a Claude session changed from the shell. getSessionMessages()
// drops the sidecar that carries them, so they are read from the entries the SDK
// hands to a session store. That is a second pass over the transcript, so each
// Bash call is looked up once, and only when it could have written something.
import { getSessionMessages, importSessionToStore } from '@anthropic-ai/claude-agent-sdk'
import { claudeSessionStoreOptions } from './claudeSessionStore'
import { registerProviderDiagnostics } from './providerDiagnostics'
import { currentProviderInstanceId } from './providerInstances'
import { readShellFileChanges, type ShellFileChanges } from './shellFileChanges'
import { summarizeShellCommand } from './shellSummary'
import type { ApiMessage, ContentBlock, SessionMessage, ToolResultBlock } from './types'

type Entry = Record<string, unknown>
export type ReadEntries = (sessionId: string, includeSubagents: boolean, visit: (entry: Entry) => void) => Promise<void>

const MAX_SESSIONS = 8
// null: looked up, and nothing was recorded for the call.
const known = new Map<string, Map<string, ShellFileChanges | null>>()

// A pass reads the transcript from its start, so in a long session one per finished command is most of
// what following a running turn costs. While the turn runs, passes wait in proportion to the last one.
// Another read always follows then; the end of the turn is looked up at once.
const IDLE_PER_PASS = 20
const MAX_WAIT_MS = 15_000
/** The web resends only the last 20 messages, and a call is two of them. */
const MAX_OWED = 8
type Pace = { notBefore: number; owed: boolean }
const paces = new Map<string, Pace>()

const sessionKey = (sessionId: string) => `${currentProviderInstanceId('claude')}:${sessionId}`

/** The last read left out diffs, so it must not be kept as the finished transcript. */
export const claudeShellEditsOwed = (sessionId: string) => paces.get(sessionKey(sessionId))?.owed === true
/** ...and they may be looked up now, though the transcript has not changed. */
export function claudeShellEditsDue(sessionId: string, now = performance.now()): boolean {
  const pace = paces.get(sessionKey(sessionId))
  return pace?.owed === true && now >= pace.notBefore
}

const readEntries: ReadEntries = async (sessionId, includeSubagents, visit) => {
  const { sessionStore } = claudeSessionStoreOptions()
  if (sessionStore) {
    // The store is the transcript here; the SDK names the key when it loads.
    await getSessionMessages(sessionId, {
      sessionStore: {
        append: async () => {},
        load: async key => {
          const entries = await sessionStore.load(key)
          for (const entry of entries ?? []) visit(entry as unknown as Entry)
          return entries
        },
      },
    })
    return
  }
  await importSessionToStore(sessionId, {
    append: async (_key, batch) => { for (const entry of batch) visit(entry as unknown as Entry) },
    load: async () => null,
  }, { includeSubagents })
}

function blocksOf(message: SessionMessage): ContentBlock[] {
  const content = message.type === 'system' ? undefined : (message.message as ApiMessage | undefined)?.content
  return Array.isArray(content) ? content : []
}

/** Whether a turn is in the middle of its tool calls. */
function betweenTools(messages: SessionMessage[]): boolean {
  const last = messages.findLast(message => message.type !== 'system' && !message.origin?.kind.startsWith('subagent:'))
  return last !== undefined && blocksOf(last).some(block => block.type === 'tool_use' || block.type === 'tool_result')
}

/** Only a command made entirely of lookups is skipped; anything unclear is looked up. */
function onlyReads(command: unknown): boolean {
  if (typeof command !== 'string' || /\b(?:find|tee|xargs|awk|sort)\b/.test(command)) return false
  const summary = summarizeShellCommand(command)
  return summary !== null && summary.verb !== 'Edited'
}

/** `live`: the messages are the session's current end, read again whenever it grows. */
export async function hydrateClaudeShellEdits(sessionId: string, messages: SessionMessage[], read: ReadEntries = readEntries, live = false): Promise<SessionMessage[]> {
  const candidates = new Set<string>()
  for (const message of messages) {
    for (const block of blocksOf(message)) {
      if (block.type !== 'tool_use') continue
      const call = block as { id?: unknown; name?: unknown; input?: { command?: unknown } }
      if (call.name === 'Bash' && typeof call.id === 'string' && !onlyReads(call.input?.command)) candidates.add(call.id)
    }
  }
  if (!candidates.size) return messages

  const key = sessionKey(sessionId)
  const found = known.get(key) ?? new Map<string, ShellFileChanges | null>()
  const wanted = new Set<string>()
  let inSubagent = false
  for (const message of messages) {
    for (const block of blocksOf(message)) {
      if (block.type !== 'tool_result') continue
      const id = (block as ToolResultBlock).tool_use_id
      if (!candidates.has(id) || found.has(id)) continue
      wanted.add(id)
      inSubagent ||= message.origin?.kind.startsWith('subagent:') === true
    }
  }
  const pace = live ? paces.get(key) : undefined
  const started = performance.now()
  const wait = pace !== undefined && started < pace.notBefore && wanted.size < MAX_OWED && betweenTools(messages)
  if (pace) pace.owed = wait && wanted.size > 0
  if (wanted.size && !wait) {
    const changes = new Map<string, ShellFileChanges>()
    try {
      await read(sessionId, inSubagent, entry => {
        const report = entry.toolUseResult as { bashEditDiff?: unknown } | undefined
        if (!report || typeof report !== 'object' || !report.bashEditDiff) return
        const content = (entry.message as { content?: unknown } | undefined)?.content
        const results = Array.isArray(content) ? content.filter(block => block?.type === 'tool_result') : []
        // The report names no call, so two results in one entry leave it ambiguous.
        const id = results.length === 1 ? results[0].tool_use_id : undefined
        const value = wanted.has(id) ? readShellFileChanges(report) : undefined
        if (value) changes.set(id, value)
      })
      for (const id of wanted) found.set(id, changes.get(id) ?? null)
      if (live) paces.set(key, { notBefore: performance.now() + Math.min(MAX_WAIT_MS, (performance.now() - started) * IDLE_PER_PASS), owed: false })
    } catch { /* The transcript still reads without its diffs; the next read asks again. */ }
  }
  known.delete(key)
  known.set(key, found)
  while (known.size > MAX_SESSIONS) {
    const oldest = known.keys().next().value!
    known.delete(oldest)
    paces.delete(oldest)
  }

  return messages.map(message => {
    let changed = false
    const content = blocksOf(message).map(block => {
      const fileChanges = block.type === 'tool_result' ? found.get((block as ToolResultBlock).tool_use_id) : undefined
      if (!fileChanges) return block
      changed = true
      return { ...block, fileChanges }
    })
    return changed ? { ...message, message: { ...message.message as ApiMessage, content } } : message
  })
}

registerProviderDiagnostics('claude:shellEdits', () => ({ sessions: known.size }))
