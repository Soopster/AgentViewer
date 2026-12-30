// A transcript put together from windows of it, and the blocks it is drawn as, for any transcript.
import assert from 'node:assert/strict'
import * as fc from 'fast-check'
import { mergeOrderedSessionMessageWindow } from '../lib/sessionMessageWindow'
import { windowForParams } from '../lib/sessionReads'
import { buildThreadedMessages } from '../lib/threading'
import type { SessionMessage } from '../lib/types'
import { rule } from './properties'

const text = fc.string({ maxLength: 12 })
/** One step of a conversation: a prompt, a reply, or a tool call with its result, which may be missing. */
const step = fc.oneof(
  fc.record({ kind: fc.constant('prompt' as const), text }),
  fc.record({ kind: fc.constant('reply' as const), text }),
  fc.record({
    kind: fc.constant('tool' as const),
    text,
    name: fc.constantFrom('Bash', 'Read', 'Edit', 'TaskGet', 'mcp__x__y', 'Unknown'),
    answered: fc.boolean(),
    failed: fc.boolean(),
  }),
)
const transcript = fc.array(step, { maxLength: 25 }).map((steps) => {
  const messages: SessionMessage[] = []
  const add = (type: 'user' | 'assistant', content: unknown) =>
    messages.push({
      type,
      uuid: `m${messages.length}`,
      session_id: 's',
      parent_tool_use_id: null,
      message: { role: type, content },
    } as unknown as SessionMessage)
  steps.forEach((item, index) => {
    if (item.kind === 'prompt') add('user', `prompt ${item.text}`)
    else if (item.kind === 'reply') add('assistant', [{ type: 'text', text: `reply ${item.text}` }])
    else {
      add('assistant', [{ type: 'tool_use', id: `t${index}`, name: item.name, input: { command: item.text } }])
      if (item.answered) add('user', [{ type: 'tool_result', tool_use_id: `t${index}`, content: item.text, is_error: item.failed }])
    }
  })
  return messages
})
/** The same messages as the server sends them again: equal, and other objects. */
const again = (messages: SessionMessage[]) => structuredClone(messages)

await rule(
  'a transcript joined from two windows of it is that transcript',
  [transcript, fc.nat(), fc.nat(), fc.nat()],
  (all, a, b, c) => {
    const start = a % (all.length + 1)
    const existing = all.slice(start)
    const from = b % (all.length + 1)
    const to = from + (c % (all.length - from + 1))
    const joined = mergeOrderedSessionMessageWindow(existing, again(all.slice(from, to)), { offset: from, previousTotal: all.length })
    if (to < start && to > from) return assert.equal(joined, null, 'a gap is not papered over')
    assert.deepEqual(joined, to > from ? all.slice(Math.min(start, from)) : existing)
    if (from >= start) assert.equal(joined, existing, 'nothing new draws nothing')
    else if (to > from)
      existing.forEach((message, index) => assert.equal(joined![start - from + index], message, 'an older page leaves the rows on screen alone'))
  },
  2000,
)
await rule('a growing transcript keeps the messages it had', [transcript, fc.nat()], (all, cut) => {
  const had = all.slice(0, cut % (all.length + 1))
  const joined = mergeOrderedSessionMessageWindow(had, again(all), { offset: 0, previousTotal: had.length })
  assert.deepEqual(joined, all)
  had.forEach((message, index) => assert.equal(joined![index], message))
})
await rule('pages of any size, put together, are the transcript', [transcript, fc.integer({ min: 1, max: 9 })], (all, limit) => {
  const pages: SessionMessage[] = []
  for (let offset = 0; offset < all.length; offset += limit) pages.push(...windowForParams(all, { offset, limit }).messages)
  assert.deepEqual(pages, all)
})
await rule('every tool call is drawn once, with its own result', [transcript], (all) => {
  type Block = { type: string; id?: string; tool_use_id?: string; content?: unknown }
  const blocks = (type: string) =>
    all.flatMap((message) => ((message.message as { content: Block[] | string }).content as Block[]).filter?.((block) => block.type === type) ?? [])
  const calls: { id: string; result: string | null }[] = []
  JSON.stringify(buildThreadedMessages(all), (_key, value) => {
    if (value?.toolUse?.id) calls.push({ id: value.toolUse.id, result: value.result?.tool_use_id ?? null })
    return value
  })
  const results = new Set(blocks('tool_result').map((block) => block.tool_use_id))
  assert.deepEqual(
    calls.map((call) => call.id).sort(),
    blocks('tool_use')
      .map((block) => block.id)
      .sort(),
  )
  for (const call of calls) assert.equal(call.result, results.has(call.id) ? call.id : null)
})
console.log('Transcripts: every rule holds')
