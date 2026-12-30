/** @jsxImportSource @opentui/react */
// The Projects panel over a stand-in service: grouping, keys, the mouse, two-press deletes, the
// message box, seeds from commands, and a narrow terminal.
import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import { useState } from 'react'
import { act, testRender } from './testRender'
import { DARK_THEME } from '../theme'
import { module } from '../../plugins/projects/tui'
import { seedProjects } from '../../plugins/projects/seed'
import { parseAgent, threadNote, usageTotal } from '../../plugins/projects/model'
import type { ProjectOperation, ProjectThread, ProjectView } from '../../lib/projects/model'

const now = Date.now()
const thread = (id: string, title: string, patch: Partial<ProjectThread> = {}): ProjectThread => ({
  id,
  title,
  task: 't',
  session: { provider: 'codex', sessionId: `s-${id}` },
  cwd: '/r',
  agent: { provider: 'codex' },
  queue: [],
  turn: { state: 'done', hostPid: 1, at: now },
  createdAt: now,
  activeAt: now,
  ...patch,
})
const project = (id: string, name: string, patch: Partial<ProjectView> = {}): ProjectView => ({
  id,
  name,
  goal: 'Ship it',
  instructions: 'Use tabs.',
  repositories: ['/r'],
  coordinator: { provider: 'claude', session: { provider: 'claude', sessionId: 'lead' }, cwd: '/r', turn: { state: 'done', hostPid: 1, at: now }, queue: [] },
  threadDefaults: { provider: 'claude' },
  continueOnLimitReset: true,
  status: 'active',
  threads: [],
  reports: [],
  autoWakes: 0,
  suggestions: [],
  setup: [],
  outputs: [],
  maxRunning: 5,
  alerts: 'attention',
  pullRequests: 'asked',
  scheduleIds: [],
  pausedScheduleIds: [],
  folders: [],
  createdAt: now,
  updatedAt: now,
  groups: {},
  interrupted: [],
  waiting: 0,
  ...patch,
})
const first = project('one', 'Checkout', {
  threads: [
    thread('a', 'Build API', { turn: { state: 'running', hostPid: 1, at: now } }),
    thread('b', 'Pick a database', { turn: { state: 'done', hostPid: 1, at: now, asked: true }, lastReply: 'I looked at two.\nPostgres or SQLite?' }),
  ],
  groups: { a: 'working', b: 'waiting' },
  waiting: 1,
  suggestions: [{ id: 'sug', title: 'Tidy', task: 'Tidy up' }],
})
let talk: import('../../lib/projects/model').ProjectConversation = { entries: [], tasks: [], cut: false, doing: null }
const applied: ProjectOperation[] = [],
  opened: string[] = []
let refuse = false
let projects = [first, project('two', 'Second')]
const services = {
  repository: { cwd: '/r', sessionId: null },
  session: { session: { provider: 'pi', sessionId: 'mine', cwd: '/r', summary: 'My chat' } },
  'session-navigation': {
    open: (ref: { sessionId: string }) => {
      opened.push(ref.sessionId)
    },
  },
  projects: {
    read: async () => ({ projects, problems: [] }),
    conversation: async () => talk,
    recent: async () => [{ provider: 'codex' as const, sessionId: 'old', cwd: '/r', title: 'Old work', at: now }],
    detail: async () => ({
      filesPath: '/p/files',
      notes: [
        { name: 'MEMORY.md', title: 'Index', content: '- x', sha256: '1' },
        { name: 'db.md', title: 'Database', content: '# Database', sha256: '2' },
      ],
      files: [],
      schedules: [],
      usage: [
        { label: 'Coordinator', provider: 'claude', tokens: 1200, cost: 0.5 },
        { label: 'Build API', provider: 'codex', tokens: null, cost: null },
      ],
    }),
    apply: async (operation: ProjectOperation) => {
      if (refuse) throw new Error('refused')
      applied.push(operation)
      return { message: `did ${operation.type}` }
    },
  },
}
let keys: (key: any) => boolean | void = () => false
let captured: unknown = false
const stored = new Map<string, unknown>()
const useStored = (name: string, initial: unknown) => {
  const [, render] = useState(0)
  return [
    stored.has(name) ? stored.get(name) : initial,
    (value: any) => {
      stored.set(name, typeof value === 'function' ? value(stored.has(name) ? stored.get(name) : initial) : value)
      render((count) => count + 1)
    },
  ]
}
const View = module.views.projects as any
const mount = async (width: number, height: number) =>
  testRender(
    <View
      services={services}
      theme={DARK_THEME}
      width={width}
      height={height}
      placement="window"
      zIndex={1}
      focused
      registerKeys={(handler: any) => {
        if (handler) keys = handler
      }}
      setCapture={(value: unknown) => {
        captured = value
      }}
      useState={useStored}
      close={() => {
        opened.push('closed')
      }}
    />,
    { width, height },
  )
let t = await mount(130, 34)
const settle = async (ms = 60) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
  await t.renderOnce()
}
const press = async (name: string, extra: Record<string, unknown> = {}) => {
  await act(async () => {
    keys({ name: name.toLowerCase(), sequence: name, ctrl: false, shift: false, meta: false, ...extra })
  })
  await settle()
}
const frame = () => t.captureCharFrame()
const click = async (text: string) => {
  const lines = frame().split('\n')
  const y = lines.findIndex((line) => line.includes(text))
  assert.ok(y >= 0, text)
  await act(async () => {
    await t.mockMouse.click(lines[y]!.indexOf(text) + 1, y)
  })
  await settle()
}

await settle(150)
let screen = frame()
assert.ok(
  screen.includes('▦ Checkout ▾') && screen.includes('1 waiting on you') && screen.includes('project 1 of 2'),
  'the header says where you are and what waits',
)
assert.ok(screen.includes('What should we work on?') && screen.includes('Ask a question or start a task'), 'the conversation is on screen beside the threads')
assert.ok(
  screen.indexOf('Waiting on you · 1') < screen.indexOf('Working · 1') && screen.indexOf('Working · 1') < screen.indexOf('Suggested'),
  'what needs you comes first',
)
assert.ok(screen.includes('Postgres or SQLite?'), 'a waiting thread shows its question, not its first line')
assert.equal(threadNote({ ...first, interrupted: ['a'] }, first.threads[0]!).startsWith('interrupted'), true)

// The cursor starts on the thread that needs you; its keys act on it.
await press('o')
assert.deepEqual(opened, ['s-b'])
await press('x')
assert.deepEqual(applied.at(-1), { type: 'resolve-thread', project: 'one', thread: 'b' })
await press('down')
await press('return')
assert.ok(!frame().includes('Build API'), 'a group folds')
await press('return')
await press('down')
await press('s')
assert.deepEqual(applied.at(-1), { type: 'stop-thread', project: 'one', thread: 'a' })
await press('down')
await press('return')
assert.deepEqual(applied.at(-1), { type: 'start-suggestion', project: 'one', suggestion: 'sug' })

// Writing to the coordinator: the box owns the keys, and Esc keeps the draft.
await press('m')
assert.equal(captured, 'input')
await act(async () => {
  await t.mockInput.typeText('Add dark mode')
})
await settle()
assert.ok(frame().includes('Add dark mode'))
await press('escape')
assert.equal(captured, false)
await press('m')
assert.ok(frame().includes('Add dark mode'), 'the draft is still there')
await press('return')
assert.deepEqual(applied.at(-1), { type: 'message', project: 'one', text: 'Add dark mode' })
assert.equal(captured, 'input', 'the box stays open for the next message')
assert.ok(!frame().includes('Add dark mode'), 'and is empty')
await press('escape')
await press('tab')

// Deleting takes two presses, and moving away disarms it.
const count = applied.length
await press('D', { shift: true })
assert.ok(frame().includes('D again deletes this project'))
await press('up')
await press('D', { shift: true })
assert.equal(applied.length, count, 'the first press only arms it')
await press('D', { shift: true })
assert.deepEqual(applied.at(-1), { type: 'delete', project: 'one' })

// The other tabs.
await press('2')
await settle(100)
screen = frame()
assert.ok(screen.includes('Use tabs.') && screen.includes('Database') && screen.includes('MEMORY.md (index)'))
await press('4')
await settle(100)
assert.ok(frame().includes('$0.50 known; 1 of 2 sessions'), 'an unknown cost is counted as unknown')
assert.equal(usageTotal([]), '$0.00 known')
await press('5')
await click('Runs on')
await press('return')
assert.ok(frame().includes('Coordinator: provider[:account] [model] [effort]'))
await press('escape')
assert.deepEqual(parseAgent('codex:work gpt high'), { provider: 'codex', providerInstanceId: 'work', model: 'gpt', effort: 'high' })
assert.throws(() => parseAgent('nobody'), /one of claude/)

// The mouse: a tab, then a project in the list.
await click('Threads')
assert.ok(frame().includes('Waiting on you'))
await click('▦ Checkout')
await click('2 ▦ Second')
assert.ok(frame().includes('No threads yet.') && frame().includes('▦ Second ▾'))
await press('[')
assert.ok(frame().includes('▦ Checkout ▾'))

// Commands reach an open panel.
await act(async () => {
  seedProjects({ message: 'From a chat' })
})
await settle()
assert.deepEqual(applied.at(-1), { type: 'message', project: 'one', text: 'From a chat' })
await act(async () => {
  seedProjects({ fromSession: true })
})
await settle()
assert.ok(frame().includes('Bring in "My chat"') && frame().includes('Move it into Checkout as a thread'))
await press('escape')
assert.ok(!frame().includes('Bring in "My chat"'), 'it can be called off')
await act(async () => {
  seedProjects({ fromSession: true })
})
await settle()
await press('4')
const created = applied.at(-1)!
assert.ok(created.type === 'create' && created.fromSession?.sessionId === 'mine' && created.name === 'My chat')
await act(async () => {
  t.renderer.destroy()
})

// Reading and answering without leaving the panel.
const ask = { id: 'p', token: 'k', title: 'Run the migration', command: 'npm run migrate', always: true }
const question = {
  id: 'q',
  token: 'z',
  title: 'A question',
  questions: [
    { question: 'Which database?', allowFreeform: true, options: [{ label: 'Postgres' }, { label: 'SQLite', value: 'lite' }] },
    { question: 'Which name?', allowFreeform: true, options: [] },
  ],
}
const waiting = (id: string, title: string, asks: unknown[], patch = {}) =>
  thread(id, title, { turn: { state: 'running', hostPid: 1, at: now, needsInput: true, asks: asks as never }, ...patch })
projects = [
  project('ask', 'Asking', {
    threads: [waiting('a', 'Migrate', [ask]), waiting('b', 'Choose', [question]), waiting('c', 'Careful', [{ ...ask, careful: true, always: false }])],
    groups: { a: 'waiting', b: 'waiting', c: 'waiting' },
    waiting: 3,
    setup: [
      { id: 's1', kind: 'repository', path: '/api' },
      { id: 's2', kind: 'instructions', text: 'Test it' },
    ],
    suggestions: [
      { id: 'g1', title: 'S', task: 't' },
      { id: 'g2', title: 'T', task: 't' },
    ],
  }),
]
stored.clear()
t = await mount(130, 44)
await settle(150)
assert.ok(frame().includes('Run the migration') && frame().includes('npm run migrate') && frame().includes('y allow'), 'the ask is in front of the person')
await press('y')
assert.deepEqual(applied.at(-1), { type: 'answer', project: 'ask', thread: 'a', answer: { ask: 'p', token: 'k', response: 'once' } })
await press('N', { shift: true })
assert.deepEqual(applied.at(-1), { type: 'answer', project: 'ask', thread: 'a', answer: { ask: 'p', token: 'k', response: 'reject' } })
await press('down')
await press('y')
assert.ok(frame().includes('1 Postgres'))
await press('2')
await act(async () => {
  await t.mockInput.typeText('shop')
})
await settle()
await press('return')
assert.deepEqual(applied.at(-1), {
  type: 'answer',
  project: 'ask',
  thread: 'b',
  answer: { ask: 'q', token: 'z', answers: { 'Which database?': ['lite'], 'Which name?': ['shop'] } },
})
const held = applied.length
await press('down')
await press('y')
assert.equal(applied.length, held, 'an ask the provider calls risky takes two presses')
await press('y')
assert.equal(applied.length, held + 1)
// Threads that change group take the cursor with them.
talk = {
  entries: [
    { id: '1', who: 'user', text: 'Pick one' },
    { id: '2', who: 'agent', text: 'I would take Postgres.' },
    { id: '3', who: 'event', event: 'started', text: 'Migrate', thread: 'a' },
  ],
  tasks: [],
  cut: false,
  doing: null,
}
projects = [
  {
    ...projects[0]!,
    coordinator: { ...projects[0]!.coordinator, turn: { state: 'done', hostPid: 1, at: now + 1 } },
    groups: { a: 'idle', b: 'waiting', c: 'waiting' },
    threads: [thread('a', 'Migrate'), projects[0]!.threads[1]!, projects[0]!.threads[2]!],
  },
]
await settle(3_100)
await click('Repository /api')
assert.ok(frame().includes('u update setup'))
await press('down')
await press('space')
assert.ok(frame().includes('[ ] Instructions'))
await press('u')
assert.equal((applied.at(-1) as { items: string[] }).items.length, 1, 'only what is still ticked is applied')
await press('g')
await press('g')
assert.deepEqual(applied.at(-1), { type: 'start-all-suggestions', project: 'ask' })
await click('Choose')
await settle(400)
assert.ok(
  frame().includes('I would take Postgres.') && frame().includes('Created a thread') && frame().includes('╰ ○ Migrate') && frame().includes('Reply in thread'),
  'the thread opens beside the conversation',
)
await press('m')
await act(async () => {
  await t.mockInput.typeText('Go on')
})
await settle()
await press('return')
assert.deepEqual(applied.at(-1), { type: 'message-thread', project: 'ask', thread: 'b', text: 'Go on' }, 'a message goes to the conversation being read')
await press('escape')
await press('escape')
assert.ok(frame().includes('Waiting on you'), 'Esc goes back to the threads before it closes anything')
await click('╰ ○ Migrate')
assert.ok(frame().includes('‹ ○ Migrate'), 'a thread named in the conversation opens from there')
await press('escape')
await press('/')
await act(async () => {
  await t.mockInput.typeText('care')
})
await settle()
await press('return')
assert.ok(frame().includes('Careful') && !frame().includes('! Choose'))
await press('escape')
assert.ok(frame().includes('! Choose'))
await press('i')
assert.ok(frame().includes('1 Old work'))
await press('return')
assert.deepEqual(applied.at(-1), { type: 'pick-up', project: 'ask', session: { provider: 'codex', sessionId: 'old', cwd: '/r', title: 'Old work' } })
await act(async () => {
  t.renderer.destroy()
})

// Narrow: the list gives way, nothing runs off the edge, and it says where you are.
projects = [first, project('two', 'Second')]
stored.clear()
t = await mount(56, 20)
await settle(150)
screen = frame()
assert.ok(
  screen.includes('▦ Checkout ▾') && screen.includes('Ask a question') && !screen.includes('Waiting on you ·') && screen.includes('esc close'),
  'it opens on the conversation',
)
await press('tab')
assert.ok(frame().includes('Waiting on you ·') && !frame().includes('Ask a question'))
await press(']')
assert.ok(frame().includes('▦ Second ▾'))
await act(async () => {
  t.renderer.destroy()
})

// A paused project says so where its message box was; the side can be put away; a thread goes on in a new session.
projects = [{ ...first, status: 'paused', coordinator: { ...first.coordinator, turn: { state: 'failed', hostPid: 1, at: now, error: 'Prompt is too long' } } }]
stored.clear()
talk = {
  entries: [
    { id: '1', who: 'event', event: 'stopped', text: '' },
    { id: '2', who: 'event', event: 'remembered', text: 'Runner', detail: 'x' },
  ],
  tasks: [],
  cut: false,
  doing: null,
}
t = await mount(130, 34)
await settle(150)
screen = frame()
assert.ok(
  screen.includes('this project is paused') &&
    !screen.includes('Ask a question') &&
    screen.includes('Stopped before it finished') &&
    screen.includes('Remembered: Runner'),
)
await press('P', { shift: true })
assert.deepEqual(applied.at(-1), { type: 'resume', project: 'one' })
await press('x')
const sent = applied.length
await press('R', { shift: true })
assert.equal(applied.length, sent)
assert.ok(frame().includes('R again goes on in a new session'))
await press('R', { shift: true })
assert.deepEqual(applied.at(-1), { type: 'restart-thread', project: 'one', thread: 'b' })
await press('z')
assert.ok(!frame().includes('Waiting on you ·') && frame().includes('R restart'), 'a failed coordinator offers it too')
await press('R', { shift: true })
await press('R', { shift: true })
assert.deepEqual(applied.at(-1), { type: 'restart-coordinator', project: 'one' })
await press('z')
assert.ok(frame().includes('Waiting on you ·'))
await press('5')
await click('Pull requests')
await press('return')
assert.deepEqual(applied.at(-1), { type: 'update', project: 'one', patch: { pullRequests: 'ready' } })
await click('Setup command')
await press('return')
await act(async () => {
  await t.mockInput.typeText('npm ci')
})
await settle()
await press('s', { ctrl: true })
assert.deepEqual(applied.at(-1), { type: 'update', project: 'one', patch: { setupCommand: 'npm ci' } })
await act(async () => {
  t.renderer.destroy()
})

// Empty.
projects = []
stored.clear()
t = await mount(100, 24)
await settle(150)
assert.ok(frame().includes('n new project here'))
await press('n')
await act(async () => {
  await t.mockInput.typeText('Fresh')
})
await settle()
await press('return')
assert.ok(frame().includes('1 Have the coordinator look it over first'))
await press('2')
assert.deepEqual(applied.at(-1), { type: 'create', name: 'Fresh', repositories: ['/r'] })
// The same menu takes a goal, files, repositories and the coordinator; Esc in one goes back to it, and a refusal keeps it all.
projects = []
stored.clear()
await act(async () => {
  t.renderer.destroy()
})
t = await mount(100, 30)
await settle(150)
const fill = async (option: string, text: string) => {
  await press(option)
  await act(async () => {
    await t.mockInput.typeText(text)
  })
  await settle()
  await press('return')
}
await press('n')
await act(async () => {
  await t.mockInput.typeText('Full')
})
await settle()
await press('return')
await fill('3', 'Ship it')
assert.ok(frame().includes('3 Goal: Ship it'))
await fill('4', '~/notes.md')
await fill('4', '\ndocs')
assert.ok(frame().includes('notes.md'))
await press('3')
await press('escape')
assert.ok(frame().includes('3 Goal: Ship it') && frame().includes('1 Have the coordinator'), 'Esc goes back to the menu')
refuse = true
await press('1')
assert.ok(frame().includes('3 Goal: Ship it') && frame().includes('refused'), 'what was filled in is kept')
refuse = false
await press('1')
assert.deepEqual(applied.at(-1), {
  type: 'create',
  name: 'Full',
  repositories: ['/r'],
  goal: 'Ship it',
  attach: [`${homedir()}/notes.md`, '/r/docs'],
  explore: true,
})
console.log('projects view smoke passed')
process.exit(0)
