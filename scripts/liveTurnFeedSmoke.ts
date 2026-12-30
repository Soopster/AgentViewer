import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createLiveTurnFeed } from '../lib/liveTurnFeed'
import { buildThreadedMessages, type ThreadedMessage } from '../lib/threading'
import type { AgentProvider, SessionMessage } from '../lib/types'

/**
 * The live turn the Web draws, replayed from turns recorded with each real provider: the rows end up
 * with the ids, blocks and order of the saved transcript, and nothing on screen moves on the way.
 */
type Fixture = { provider: AgentProvider; sessionId: string; frames: unknown[]; saved: SessionMessage[] }
const essence = (messages: readonly ThreadedMessage[]) =>
  messages
    .filter((message) => message.role === 'assistant')
    .flatMap((message) => {
      const blocks = message.blocks
        .filter((block) => block.type !== 'thinking')
        .map((block) =>
          block.type === 'text'
            ? { type: 'text', text: block.text }
            : block.type === 'tool_thread'
              ? {
                  type: 'tool',
                  id: block.toolUse.id,
                  name: block.toolUse.name,
                  input: block.toolUse.input,
                  result: block.result?.content,
                  failed: Boolean(block.result?.is_error),
                }
              : { type: block.type },
        )
      return blocks.length ? [{ uuid: message.uuid, blocks }] : []
    })
const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown

for (const provider of ['claude', 'codex', 'opencode', 'copilot', 'pi'] as const) {
  const fixture = JSON.parse(readFileSync(new URL(`./fixtures/live-turns/${provider}.json`, import.meta.url), 'utf8')) as Fixture
  const feed = createLiveTurnFeed(() => ({ sessionId: fixture.sessionId, provider }))
  let texts = 0
  let running = 0
  let last: readonly ThreadedMessage[] = feed.rows
  for (const frame of fixture.frames) {
    const change = feed.apply(frame)
    const now = feed.rows
    if (change === 'text') {
      texts++
      assert.equal(now.length, last.length, `${provider}: more of a reply adds no row`)
      assert.ok(
        now.slice(0, -1).every((row, index) => row === last[index]),
        `${provider}: more of a reply leaves the other rows alone`,
      )
    }
    if (!change) assert.equal(now, last, `${provider}: a frame that shows nothing reports nothing`)
    assert.ok(now.length >= last.length, `${provider}: no row is taken away`)
    assert.equal(new Set(now.map((row) => row.uuid)).size, now.length, `${provider}: ids are unique`)
    if (now.some((row) => row.blocks.some((block) => block.type === 'tool_thread' && !block.result))) running++
    last = now
  }
  assert.ok(texts > 0, `${provider}: a reply grows as it is written`)
  assert.ok(running > 0, `${provider}: a tool is shown while it runs`)
  assert.deepEqual(plain(essence(last)), plain(essence(buildThreadedMessages(fixture.saved))), `${provider}: live rows equal the saved rows`)
}

const stream = (event: unknown, parent: string | null = null) => ({ type: 'stream_event', session_id: 's', parent_tool_use_id: parent, uuid: 'x', event })
const delta = (index: number, value: Record<string, unknown>, parent: string | null = null) =>
  stream({ type: 'content_block_delta', index, delta: value }, parent)

// Thinking keeps its place above what followed it, and a sub-agent's frames never reach the main reply.
{
  const feed = createLiveTurnFeed(() => ({ sessionId: 's', provider: 'claude' }))
  assert.equal(feed.apply(delta(0, { type: 'thinking_delta', thinking: 'Look first.' })), 'thinking')
  assert.equal(feed.thought, 'Look first.')
  assert.equal(feed.apply(delta(1, { type: 'text_delta', text: 'Looking' })), 'rows')
  assert.equal(feed.thought, '')
  assert.equal(feed.apply(delta(1, { type: 'text_delta', text: ' now.' })), 'text')
  const before = feed.rows
  assert.equal(feed.apply(delta(1, { type: 'text_delta', text: 'sub-agent words' }, 'toolu_parent')), null)
  assert.equal(
    feed.apply(stream({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'sub', name: 'Bash', input: {} } }, 'toolu_parent')),
    null,
  )
  assert.equal(feed.rows, before)
  feed.apply(stream({ type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 't', name: 'Bash', input: {} } }))
  feed.apply(delta(2, { type: 'input_json_delta', partial_json: '{"command":"ls"}' }))
  feed.apply(stream({ type: 'content_block_stop', index: 2 }))
  const tool = () => feed.rows.flatMap((row) => row.blocks).find((block) => block.type === 'tool_thread')
  assert.deepEqual(tool()?.toolUse.input, { command: 'ls' })
  assert.equal(tool()?.result, null, 'a call that has been written is still running')
  assert.deepEqual(
    feed.rows.map((row) => row.blocks[0]!.type),
    ['thinking', 'text', 'tool_thread'],
  )
  // A reply the model took back goes, and the next one starts afresh.
  feed.retract(new Set())
  feed.apply(delta(1, { type: 'text_delta', text: 'Again' }))
  assert.equal(
    feed.rows
      .at(-1)!
      .blocks.map((block) => (block.type === 'text' ? block.text : ''))
      .join(''),
    'Again',
  )
}
// OpenCode 1 sends a thought in the same field as a reply, and ACP as a row of its own.
{
  const openCode = createLiveTurnFeed(() => ({ sessionId: 's', provider: 'opencode' }))
  const part = (type: string, properties: Record<string, unknown>) => ({ type: 'opencode_event', messageRole: 'assistant', event: { type, properties } })
  openCode.apply(part('message.part.updated', { part: { id: 'p', messageID: 'm', type: 'reasoning', text: '' } }))
  assert.equal(openCode.apply(part('message.part.delta', { messageID: 'm', partID: 'p', field: 'text', delta: 'Hmm' })), 'thinking')
  assert.equal(openCode.thought, 'Hmm')
  const acp = createLiveTurnFeed(() => ({ sessionId: 's', provider: 'acp' }))
  acp.apply({
    type: 'acp_message',
    append: false,
    message: { type: 'assistant', uuid: 'a', message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'Well' }] } },
  })
  assert.equal(acp.thought, 'Well')
}
// The user's own command keeps its output in the row that asked for it.
{
  const feed = createLiveTurnFeed(() => ({ sessionId: 's', provider: 'pi' }))
  feed.apply({ type: 'pi_bash_delta', command: 'ls', delta: 'a\n' })
  feed.apply({ type: 'pi_bash_delta', command: 'ls', delta: 'b\n' })
  assert.deepEqual(
    feed.rows.map((row) => [row.role, row.blocks]),
    [
      [
        'user',
        [
          { type: 'bash_input', command: 'ls' },
          { type: 'bash_output', stdout: 'a\nb', stderr: '' },
        ],
      ],
    ],
  )
}
console.log('Live turn feed: replies, thinking and tools of every provider appear in order and match the saved transcript')
