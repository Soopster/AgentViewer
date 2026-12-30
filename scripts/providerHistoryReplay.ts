// Minimal SDK history fixtures, independent of local provider credentials or stores.
// Replay growing prefixes and a reconnect that delivers the last snapshot twice.
import assert from 'node:assert/strict'
import { buildThreadedMessages } from '../lib/threading'
import { normalizeClaudeHistoryMessages } from '../lib/claudeMapper'
import { mapCodexThreadToMessages } from '../lib/codexMapper'
import { mapOpenCodeMessagesToSessionMessages } from '../lib/opencodeMapper'
import { mapCopilotEventsToSessionMessages } from '../lib/copilotMapper'
import { mapPiMessagesToSessionMessages } from '../lib/piMapper'
import { mapAcpBufferedMessages } from '../lib/acpMapper'
import { mapLmstudioSessionToMessages } from '../lib/lmstudioMapper'
import type { SessionMessage } from '../lib/types'

const session = 'history-replay'
const turns = ['Repeat this', 'First answer', 'Repeat this', 'Second answer'].map((text, index) => {
  const time = 1700000000000 + index * 1000
  return { id: 'msg-' + index, role: index % 2 ? 'assistant' : 'user', time, createdAt: new Date(time).toISOString(), text, block: { type: 'text', text } }
})
const providers: Record<string, (rows: typeof turns) => SessionMessage[]> = {
  claude: (rows) =>
    normalizeClaudeHistoryMessages(
      rows.map((r) => ({
        type: r.role,
        uuid: r.id,
        session_id: session,
        timestamp: r.createdAt,
        message: { role: r.role, content: [r.block] },
      })),
    ),
  codex: (rows) =>
    mapCodexThreadToMessages({
      id: session,
      turns: rows
        .filter((r) => r.role === 'user')
        .map((r, i) => ({
          id: 'turn-' + i,
          startedAt: r.time / 1000,
          status: 'completed',
          items: rows
            .slice(i * 2, i * 2 + 2)
            .map((m) => (m.role === 'user' ? { type: 'userMessage', id: m.id, content: [m.block] } : { type: 'agentMessage', id: m.id, text: m.text })),
        })),
    } as Parameters<typeof mapCodexThreadToMessages>[0]),
  opencode: (rows) =>
    mapOpenCodeMessagesToSessionMessages(
      rows.map((r) => ({
        info: { id: r.id, sessionID: session, role: r.role, time: { created: r.time }, tokens: { input: 1, output: 2, cache: { read: 0, write: 0 } } },
        parts: [r.block],
      })) as Parameters<typeof mapOpenCodeMessagesToSessionMessages>[0],
    ),
  pi: (rows) =>
    mapPiMessagesToSessionMessages(
      session,
      rows.map((r) => ({
        role: r.role,
        content: [r.block],
        timestamp: r.time,
        usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
      })) as Parameters<typeof mapPiMessagesToSessionMessages>[1],
    ),
  copilot: (rows) =>
    mapCopilotEventsToSessionMessages(
      session,
      rows.map((r) => ({
        type: r.role + '.message',
        id: r.id,
        timestamp: r.createdAt,
        data: { messageId: r.id, content: r.text },
      })) as Parameters<typeof mapCopilotEventsToSessionMessages>[1],
    ),
  acp: (rows) =>
    mapAcpBufferedMessages(
      session,
      'acp',
      rows.map((r, index) => ({
        index,
        receivedAt: r.time,
        message: {
          kind: 'session_update',
          notification: { sessionId: session },
          update: { sessionUpdate: r.role === 'user' ? 'user_message_chunk' : 'agent_message_chunk', content: r.block },
        },
      })) as Parameters<typeof mapAcpBufferedMessages>[2],
    ),
  lmstudio: (rows) =>
    mapLmstudioSessionToMessages({
      id: session,
      messages: rows.map((r) => ({
        id: r.id,
        role: r.role,
        content: r.text,
        createdAt: r.createdAt,
      })),
    } as Parameters<typeof mapLmstudioSessionToMessages>[0]),
}
for (const [provider, map] of Object.entries(providers)) {
  let previous: string[] = []
  for (let count = 1; count <= turns.length; count++) {
    const rows = turns.slice(0, count)
    const messages = map(rows)
    const keys = messages.map((m) => m.uuid)
    assert.deepEqual(keys.slice(0, previous.length), previous, provider + ': unstable messages')
    previous = keys
    assert.ok(messages.every((m) => m.session_id === session))
    const transcript = buildThreadedMessages([...messages, ...map(rows)])
    assert.deepEqual(
      transcript.map((m) => [m.role, m.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')]),
      rows.map((r) => [r.role, r.text]),
      provider + ': duplicate or missing transcript row',
    )
  }
  console.log(provider, 'history replay passed')
}
