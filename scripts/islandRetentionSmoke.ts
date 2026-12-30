// The activity island across a workspace switch, where the observer is re-activated and the new
// reader neither lists nor shows what is running elsewhere.
import assert from 'node:assert/strict'
import { createActivityFeed } from '../lib/plugins/activityFeed'
import type { PluginActivitySnapshot, PluginApplicationContext } from '../lib/plugins/application'
import { sessionIdentityKey } from '../lib/sessionIdentity'
import { application } from '../plugins/dynamic-island/observer'
import { buildPluginTaskRegistry } from '../lib/plugins/taskRegistry'
import type { ThreadedMessage } from '../lib/threading'
import { retainTaskActivities } from '../plugins/dynamic-island/retained'

const target = { provider: 'codex' as const, sessionId: 'elsewhere' }
const key = sessionIdentityKey(target)
const feed = createActivityFeed()
const activate = () => {
  const disposers: (() => void)[] = []
  const observer = application.activate({
    services: { activity: feed, permissions: {}, repository: {} },
    defer: (dispose: () => void) => disposers.push(dispose),
    signal: new AbortController().signal,
  } as unknown as PluginApplicationContext)
  return {
    publish: (snapshot: Partial<PluginActivitySnapshot>) =>
      observer!.onSessionActivity!({ now: Date.now(), activity: new Map([[key, 'running']]), sessions: [], selectedKey: null, focused: true, ...snapshot }),
    dispose: () => disposers.forEach((dispose) => dispose()),
  }
}
const row = () => feed.getSnapshot().find((item) => item.id === `session:${key}`)

const first = activate()
first.publish({ sessions: [{ key, title: 'Fix the build', target }] })
assert.equal(row()?.title, 'Fix the build')
const task = { id: `task:${key}:1`, source: 'background-tasks', title: 'Worker build', status: 'running' as const, target }
assert.equal(retainTaskActivities([{ target }], [task]).length, 1)
first.dispose()

const second = activate()
second.publish({ sessions: [{ key, title: '', target }] })
assert.equal(row()?.title, 'Fix the build', 'a running session keeps its name in a workspace that does not list it')
assert.deepEqual(row()?.target, target)
second.publish({})
assert.equal(row()?.title, 'Fix the build')
assert.equal(retainTaskActivities([], []).length, 1, 'its background task stays while it runs unobserved')
second.publish({ activity: new Map() })
assert.equal(retainTaskActivities([], []).length, 0, 'and leaves when the session stops')

// A running command a transcript never closes: not shown for an idle session, nor revived by its next turn.
const stale = { ...task, id: `task:${key}:stale` }
assert.equal(retainTaskActivities([{ target }], [stale], 0).length, 0, 'an idle session has no running tasks')
assert.equal(retainTaskActivities([{ target }], [{ ...stale, status: 'error' as const }], 0).length, 1, 'a failure still shows')
retainTaskActivities([{ target }], [stale], 0)
second.publish({})
assert.equal(retainTaskActivities([{ target }], [stale], 60_000).length, 0)
assert.equal(retainTaskActivities([{ target }], [stale, task], 60_000).length, 1, 'a new task of the same session shows')
// A paused session holds exactly the tasks its runtime says it does.
const other = { ...task, id: `task:${key}:gone`, context: { taskId: 'gone' } }
const kept = { ...task, id: `task:${key}:kept`, context: { taskId: 'kept' } }
second.publish({ activity: new Map([[key, 'waiting']]), waiting: new Map([[key, { tasks: [{ id: 'kept', description: 'x' }], wakeups: 0 }]]) })
assert.deepEqual(
  retainTaskActivities([{ target }], [kept, other], 60_000).map((row) => row.id),
  [kept.id],
)
second.publish({})
assert.equal(retainTaskActivities([{ target }], [kept, other], 60_000).length, 2)
second.dispose()

// History closes a background command with the notification the model was sent, or a TaskStop.
const background = (id: string) => ({
  role: 'assistant',
  uuid: `start-${id}`,
  provider: 'claude',
  blocks: [
    {
      type: 'tool_thread',
      toolUse: { type: 'tool_use', id: `use-${id}`, name: 'Bash', input: { command: 'next dev' } },
      result: { type: 'tool_result', tool_use_id: `use-${id}`, content: `Command running in background with ID: ${id}.` },
    },
  ],
})
const registry = buildPluginTaskRegistry({
  persisted: [
    background('done'),
    background('stopped'),
    background('open'),
    { role: 'user', uuid: 'note', provider: 'claude', blocks: [{ type: 'task_notification', taskId: 'done', status: 'killed', summary: 'ended' }] },
    {
      role: 'assistant',
      uuid: 'stop',
      provider: 'claude',
      blocks: [
        {
          type: 'tool_thread',
          toolUse: { type: 'tool_use', id: 'use-stop', name: 'TaskStop', input: { task_id: 'stopped' } },
          result: { type: 'tool_result', tool_use_id: 'use-stop', content: 'ok' },
        },
      ],
    },
  ] as unknown as ThreadedMessage[],
})
assert.deepEqual(
  [...registry.values()].map((entry) => [entry.id, entry.status]),
  [
    ['done', 'stopped'],
    ['stopped', 'stopped'],
    ['open', 'in_progress'],
  ],
)
console.log('Activity island retention smoke passed')
process.exit(0)
