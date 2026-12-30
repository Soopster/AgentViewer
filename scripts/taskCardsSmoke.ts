// What the terminal's task cards say, for each task tool and each state a task can be in.
import assert from 'node:assert/strict'
import { buildTaskActiveForms, formatTaskTool } from '../tui/format/tasks'
import type { ThreadedMessage } from '../lib/threading'

type ToolThread = Parameters<typeof formatTaskTool>[0]

const call = (name: string, input: object, result?: unknown, failed = false) =>
  ({
    type: 'tool_thread',
    toolUse: { type: 'tool_use', id: name, name, input },
    result:
      result === undefined
        ? null
        : { type: 'tool_result', tool_use_id: name, content: typeof result === 'string' ? result : JSON.stringify(result), is_error: failed },
  }) as unknown as ToolThread
const card = (thread: ToolThread, expanded = false, forms?: Map<string, string>) => formatTaskTool(thread, expanded, forms).map((line) => line.text.trim())

// Every tool says why it failed: the first line of it, and all of it once opened.
for (const name of ['TaskCreate', 'TaskUpdate', 'TaskGet', 'TaskList', 'TaskStop']) {
  const failed = call(name, { taskId: '9' }, '<tool_use_error>No task 9\nIt was removed</tool_use_error>', true)
  assert.deepEqual(card(failed).slice(1), ['✗ No task 9'], name)
  assert.deepEqual(card(failed, true).slice(1), ['✗ No task 9', 'It was removed'], name)
  assert.deepEqual(card(call(name, { taskId: '9' }, '', true)).slice(1), ['✗ ERROR'], `${name} without a reason`)
  assert.equal(card(call(name, { taskId: '9' })).length, 1, `${name} while it runs says nothing of a result`)
}
assert.equal(card(call('TaskList', {}, 'broken', true))[0], 'tool TaskList', 'a list that failed is not a list of 0 tasks')

assert.deepEqual(card(call('TaskStop', { task_id: '3' }, 'ok')), ['tool TaskStop #3', '✓ stopped'])
assert.equal(card(call('TaskCreate', { subject: 'Write it' }, 'Task #4 created successfully: Write it')).at(-1), '✓ created')
assert.deepEqual(card(call('TaskGet', { taskId: '5' }, { task: null })), ['tool TaskGet #5', 'task not found'])
assert.deepEqual(
  card(call('TaskGet', { taskId: '5' }, { task: { id: '5', subject: 'Read', status: 'pending', blockedBy: ['1', '2'], blocks: ['7'] } })).slice(2),
  ['↳ blocked by #1, #2', '⤴ blocks #7'],
)
assert.equal(card(call('TaskGet', { taskId: '5' }, { task: { id: '5', subject: 'Read', blockedBy: [] } })).length, 2, 'nothing blocks it')
assert.match(
  card(call('TaskUpdate', { taskId: '5', status: 'completed' }, { success: true, statusChange: { from: 'pending', to: 'in_progress' } }))[0]!,
  /#5 → pending → in_progress/,
)
assert.match(card(call('TaskUpdate', { taskId: '5', status: 'completed' }, { success: true, statusChange: { to: 'in_progress' } }))[0]!, /#5 → completed/)

// A list is in groups, and a task waits only for those that are not done.
const tasks = [
  { id: '1', subject: 'Done', status: 'completed' },
  { id: '2', subject: 'Runs', status: 'in_progress' },
  { id: '3', subject: 'Free', status: 'pending', blockedBy: ['1'] },
  { id: '4', subject: 'Waits', status: 'pending', blockedBy: ['1', '2'] },
  { id: '5', subject: 'Killed', status: 'killed' },
  { id: '6', subject: 'Stopped', status: 'stopped' },
]
const forms = buildTaskActiveForms([
  { blocks: [call('TaskUpdate', { taskId: '2', activeForm: 'Running it' }), call('TaskUpdate', { taskId: '3', activeForm: ' ' })] },
] as unknown as ThreadedMessage[])
assert.deepEqual([...forms], [['2', 'Running it']])
const list = card(call('TaskList', {}, { tasks }), true, forms)
const groupOf = (subject: string) => {
  const at = list.findIndex((text) => text.includes(subject))
  return list.slice(0, at).findLast((text) => / · \d+$/.test(text))
}
assert.equal(list[0], 'tool TaskList: 6 tasks')
assert.ok(groupOf('Killed') === groupOf('Stopped') && groupOf('Killed')!.endsWith(' · 2'), 'killed and stopped are one group')
assert.ok(new Set([groupOf('Done'), groupOf('Running it'), groupOf('Free'), groupOf('Waits'), groupOf('Killed')]).size === 5, list.join('\n'))
assert.deepEqual(
  list.filter((text) => text.startsWith('↳')),
  ['↳ blocked by #2'],
)

// Folded, it says how many are left out.
const many = card(
  call('TaskList', {}, { tasks: Array.from({ length: 30 }, (_, i) => ({ id: `${i}`, subject: `t${i}`, status: i % 2 ? 'pending' : 'completed' })) }),
)
const shown = many.filter((text) => /#\d+ t\d+/.test(text)).length
assert.ok(shown > 0 && shown < 30)
assert.equal(many.at(-1), `… ${30 - shown} more`)
console.log('Task cards: every tool, failure and state')
