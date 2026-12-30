import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createAcpUpdateMapper, mapAcpBufferedMessages } from '../lib/acpMapper'
import type { AcpBufferedMessage } from '../lib/acpClientPool'
import { upsertComposerMessage } from '../lib/composerTranscript'
import { applyLiveTurnUpdate, createLiveTurnRows, createToolInputReader, type LiveTurnUpdate } from '../lib/liveTurnRows'
import { buildThreadedMessages, type ThreadedMessage } from '../lib/threading'
import type { AgentProvider, SessionMessage } from '../lib/types'

/**
 * Replays turns recorded from the real providers and checks the live rows against the saved ones: the
 * same ids, blocks and order, so nothing moves or repeats when the saved transcript takes over.
 */
type Fixture = { provider: AgentProvider; sessionId: string; frames: unknown[]; saved: SessionMessage[] }

/** A saved row as a live one would be: reasoning is shown in its own channel while the turn runs. */
const essence = (messages: ThreadedMessage[]) =>
  messages
    .filter((message) => message.role === 'assistant')
    .flatMap((message) => {
      const blocks = message.blocks.filter((block) => block.type !== 'thinking')
      return blocks.length ? [{ uuid: message.uuid, blocks: JSON.parse(JSON.stringify(blocks)) as unknown }] : []
    })

function replay(provider: AgentProvider, sessionId: string, frames: unknown[], each?: (rows: ThreadedMessage[], update: LiveTurnUpdate) => void) {
  const live = createLiveTurnRows(() => ({ sessionId, provider }))
  let rows: ThreadedMessage[] = []
  for (const frame of frames) {
    const update = live.apply(frame)
    if (!update) continue
    rows = applyLiveTurnUpdate(rows, update, sessionId, upsertComposerMessage)
    each?.(rows, update)
  }
  return rows
}

for (const provider of ['opencode', 'copilot', 'pi'] as const) {
  const fixture = JSON.parse(readFileSync(new URL(`./fixtures/live-turns/${provider}.json`, import.meta.url), 'utf8')) as Fixture
  const order: string[] = []
  let running = 0
  const rows = replay(provider, fixture.sessionId, fixture.frames, (now, update) => {
    // A row keeps its place: nothing already shown moves below something newer.
    for (const [from, to] of update.renamed ? [[update.renamed.from, update.renamed.to]] : []) {
      const at = order.indexOf(from!)
      if (at >= 0) order[at] = to!
    }
    for (const { uuid } of now) if (!order.includes(uuid)) order.push(uuid)
    const shown = now.map((message) => message.uuid)
    assert.deepEqual(
      shown,
      order.filter((uuid) => shown.includes(uuid)),
      `${provider}: rows keep their order`,
    )
    const tools = now.flatMap((message) => message.blocks.flatMap((block) => (block.type === 'tool_thread' ? [block] : [])))
    assert.equal(new Set(tools.map((tool) => tool.toolUse.id)).size, tools.length, `${provider}: a tool is shown once`)
    if (tools.some((tool) => !tool.result)) running++
  })
  assert.ok(running > 0, `${provider}: a tool is shown while it runs`)
  assert.deepEqual(essence(rows), essence(buildThreadedMessages(fixture.saved)), `${provider}: live rows equal the saved rows`)
}

// Text and tools of one ACP reply: pieces join one row, and a tool's later name and arguments reach its card.
{
  const updates: Record<string, unknown>[] = [
    { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'go' } },
    { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'hm' } },
    { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Look' } },
    { sessionUpdate: 'usage_update' },
    { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ing now.' } },
    { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Terminal', rawInput: {} },
    { sessionUpdate: 'tool_call_update', toolCallId: 't1', title: 'ls', rawInput: { command: 'ls' } },
    { sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'a.ts' } }] },
    { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done' } },
    { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '.' } },
  ]
  const buffered = [...updates.map((update) => ({ kind: 'session_update', update })), { kind: 'stop', stopReason: 'end_turn' }].map((message, index) => ({
    index,
    receivedAt: 1_700_000_000_000 + index,
    message,
  })) as unknown as AcpBufferedMessage[]
  const map = createAcpUpdateMapper('s', 'claude-acp')
  const frames = buffered.flatMap((entry) => {
    const mapped = map(entry)
    return mapped ? [{ type: 'acp_message', ...mapped }] : []
  })
  const saved = buildThreadedMessages(mapAcpBufferedMessages('s', 'claude-acp', buffered))
  const live = essence(replay('claude-acp', 's', frames))
  assert.deepEqual(live, essence(saved), 'acp: live rows equal the saved rows')
  assert.equal(live.length, 3, 'acp: two replies around one tool')
  assert.match(JSON.stringify(live), /Looking now\..*"command":"ls".*a\.ts.*Done\./)
}

// Copilot: a tool can stream, run and finish before the message that asked for it arrives.
{
  const event = (type: string, data: unknown, extra = {}) => ({ type: 'copilot_event', event: { type, data, ...extra } })
  const rows = replay('copilot', 's', [
    event('assistant.tool_call_delta', { toolCallId: 'c1', toolName: 'bash', inputDelta: '{"command":"ec' }),
    event('assistant.message_delta', { messageId: 'child', deltaContent: 'from a sub-agent' }, { agentId: 'a1' }),
    event('tool.execution_start', { toolCallId: 'c1', toolName: 'bash', arguments: { command: 'echo' } }),
    event('tool.execution_complete', { toolCallId: 'c1', success: true, result: { content: 'out' } }),
    event('assistant.message', { messageId: 'm1', content: '', toolRequests: [{ toolCallId: 'c1', name: 'bash', arguments: { command: 'echo' } }] }),
  ])
  assert.equal(rows.length, 1, 'copilot: one card, and no sub-agent text')
  assert.equal(rows[0]!.uuid, 'm1')
  assert.match(JSON.stringify(rows[0]!.blocks), /"out"/)
}

// OpenCode: the user's own message streams as parts too, and is not a reply.
assert.equal(
  replay('opencode', 's', [
    {
      type: 'opencode_event',
      messageRole: 'user',
      event: { type: 'message.part.updated', properties: { part: { id: 'p', messageID: 'm', type: 'text', text: 'hi' } } },
    },
  ]).length,
  0,
)

// A long argument is read a bounded number of times, and always in full at the end.
{
  const reader = createToolInputReader()
  let reads = 0
  const body = 'x'.repeat(50_000)
  for (const char of `{"content":"${body}`) if (reader.push(char)) reads++
  reader.push('"}')
  assert.ok(reads < 200, `a 50,000 character argument was read ${reads} times`)
  assert.deepEqual(reader.finish(), { content: body })
}

console.log('live turn rows smoke: ok')
