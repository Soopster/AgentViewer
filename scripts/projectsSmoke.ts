import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import path from 'node:path'

const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'projects-')))
process.env.BRUMBY_PROJECTS_DIR = path.join(base, 'projects')
process.env.BRUMBY_SCHEDULES_DIR = path.join(base, 'schedules')
process.env.BRUMBY_ARCHIVE_DIR = path.join(base, 'archive')
process.env.BRUMBY_PR_WATCH_DIR = path.join(base, 'watches')
process.env.BRUMBY_PROJECTS_HOST = '0'
const { threadGroup, AUTO_RESOLVE_MS, INSTRUCTIONS_MAX_CHARS } = await import('../lib/projects/model')
const store = await import('../lib/projects/store')
const { applyProject, projectView, readProjectDetail, resolveProject } = await import('../lib/projects/service')
const host = await import('../lib/projects/host')
const memory = await import('../lib/projects/memory')
const { REPORTS_MESSAGE } = await import('../lib/projects/context')
const { runProjectTool } = await import('../lib/projects/agentTools')
const { behavior } = await import('../plugins/projects/server')
const { manifest } = await import('../plugins/projects/manifest')
const { PROJECT_BLOCK } = await import('../lib/projects/block')
const { listSchedulesWithRuns } = await import('../lib/schedules/service')
type Thread = import('../lib/projects/model').ProjectThread
type SessionMessage = import('../lib/types').SessionMessage
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const DEAD = spawnSync('true').pid!

// Groups: first match wins.
{
  const now = 1_000_000_000_000
  const alive = (pid: number) => pid === 1
  const thread = (patch: Partial<Thread> = {}, turn: Partial<Thread['turn']> = {}): Thread => ({
    id: 't',
    title: 'T',
    task: '',
    session: null,
    cwd: '/r',
    agent: { provider: 'codex' },
    queue: [],
    createdAt: now,
    activeAt: now,
    ...patch,
    turn: { state: 'done', hostPid: 1, at: now, ...turn },
  })
  const pr = { url: 'u', number: 1, repo: 'o/r', state: 'OPEN' as const, approved: false, autoMerge: false }
  const group = (value: Thread) => threadGroup(value, now, alive)
  assert.equal(group(thread()), 'idle')
  assert.equal(group(thread({}, { state: 'running' })), 'working')
  assert.equal(group(thread({}, { state: 'queued', hostPid: 0 })), 'working', 'work nobody has claimed yet is not an interruption')
  assert.equal(group(thread({}, { state: 'running', needsInput: true })), 'waiting')
  assert.equal(group(thread({}, { state: 'running', hostPid: 2 })), 'waiting', 'a dead host is an interrupted turn, not a working one')
  assert.equal(group(thread({ pr }, { state: 'failed' })), 'waiting', 'a failure outranks its open pull request')
  assert.equal(group(thread({ pr }, { asked: true })), 'waiting')
  assert.equal(group(thread({ queue: ['answer'] }, { asked: true })), 'working', 'an answer on its way stops it waiting on the person')
  assert.equal(group(thread({ pr })), 'review')
  assert.equal(group(thread({ pr: { ...pr, autoMerge: true } })), 'review', 'auto-merge without approval still needs a review')
  assert.equal(group(thread({ pr: { ...pr, autoMerge: true, approved: true } })), 'landing')
  assert.equal(group(thread({ pr: { ...pr, queued: true } })), 'landing', 'the merge queue is landing whatever else is said')
  assert.equal(group(thread({ pr: { ...pr, state: 'MERGED' } })), 'resolved')
  assert.equal(group(thread({ pr: { ...pr, state: 'MERGED' }, reopenedAt: now })), 'idle', 'reopening a merged thread holds')
  assert.equal(group(thread({ activeAt: now - AUTO_RESOLVE_MS })), 'resolved')
  assert.equal(group(thread({ activeAt: now - AUTO_RESOLVE_MS }, { state: 'running' })), 'working', 'a live turn is never resolved by age')
}

// A repository, and a stand-in for the providers.
const repo = path.join(base, 'repo')
mkdirSync(repo)
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
git(repo, 'init', '-b', 'main')
git(repo, 'config', 'user.email', 'smoke@example.com')
git(repo, 'config', 'user.name', 'smoke')
writeFileSync(path.join(repo, 'a.txt'), 'a\n')
git(repo, 'add', '.')
git(repo, 'commit', '-m', 'first')

type Turn = { sessionId: string; body: Record<string, unknown>; message: string; end: (failure?: string) => void }
type Ask = import('../lib/projects/model').ProjectAsk
const turns: Turn[] = [],
  live = new Map<string, Ask[]>(),
  answered: unknown[] = []
let answerFails = ''
const ASK: Ask = { id: 'p1', token: 'tok', title: 'Run tests', command: 'npm test', always: true }
const replies = new Map<string, SessionMessage[]>(),
  interrupted: string[] = [],
  notices: string[] = []
let created = 0,
  resetsAt: number | null = null,
  blocked = ''
const target = (sessionId: string) => ({ provider: 'claude' as const, sessionId })
const signal = new AbortController().signal
const before = async (sessionId: string, message: string) => behavior.beforeTurn!({ target: target(sessionId), signal, body: { message } })
const settled = (sessionId: string) =>
  behavior.afterTurn!({ target: target(sessionId), signal, followUps: 0, readMessages: async () => replies.get(sessionId) ?? [] })
const say = (sessionId: string, text: string) => {
  replies.set(sessionId, [
    {
      type: 'assistant',
      uuid: `${sessionId}-${Math.random()}`,
      session_id: sessionId,
      message: { role: 'assistant', content: [{ type: 'text', text }] },
      parent_tool_use_id: null,
    } as unknown as SessionMessage,
  ])
}
const linked: string[] = [],
  left = new Map<string, { at: number; live: boolean }>()
const deps = {
  createSession: async (agent: { provider: string }) => ({ session: { provider: agent.provider as 'claude', sessionId: `s${++created}` }, isPending: true }),
  runTurn: async (session: { sessionId: string }, body: Record<string, unknown>) => {
    // Agent memory runs first and adds a block whose tag begins like ours.
    const result = await before(session.sessionId, `${body.message}\n\n<brumby_project_memory>\nA memory.\n</brumby_project_memory>`)
    if (result?.action === 'block') {
      blocked = result.reason
      return result.reason
    }
    live.set(session.sessionId, [])
    const failure = await new Promise<string | undefined>((resolve) =>
      turns.push({
        sessionId: session.sessionId,
        body,
        message: result?.action === 'patch' ? String(result.body.message) : String(body.message),
        end: resolve,
      }),
    )
    live.delete(session.sessionId)
    return failure ?? null
  },
  interrupt: async (session: { sessionId: string }) => {
    interrupted.push(session.sessionId)
  },
  running: async () => [...live].map(([sessionId, asks]) => ({ sessionId, provider: 'claude', asks })),
  answer: async (_session: unknown, answer: unknown) => {
    answered.push(answer)
    if (answerFails) throw new Error(answerFails)
  },
  setTitle: async () => {},
  linkPullRequest: async (session: { sessionId: string }) => {
    linked.push(session.sessionId)
  },
  readMessages: async (session: { sessionId: string }) => replies.get(session.sessionId) ?? [],
  background: async (session: { sessionId: string }) => left.get(session.sessionId) ?? null,
  limitResetsAt: async () => resetsAt,
  notify: async (_session: unknown, title: string) => {
    notices.push(title)
  },
}
host.setProjectHostDepsForTest(deps)
let clock = Date.now()
/** A new session's worktree takes git a while on a busy machine. */
const starting = async () =>
  (await store.listProjects()).projects.some((project) =>
    [project.coordinator, ...project.threads].some(
      (owner) => owner.turn.state === 'running' && owner.turn.hostPid === process.pid && !turns.some((turn) => turn.sessionId === owner.session?.sessionId),
    ),
  )
const tick = async (ahead = 0) => {
  clock = Date.now() + ahead
  await host.runProjectsTick(clock)
  for (let at = 0; at < 60 || (at < 1_000 && (await starting())); at++) await wait(5)
}
/** Ends a session's newest turn with a reply, as the send path would. */
const finish = async (sessionId: string, text: string) => {
  say(sessionId, text)
  turns.findLast((turn) => turn.sessionId === sessionId)!.end()
  await wait(20)
  await settled(sessionId)
}

const { project: id } = await applyProject({
  type: 'create',
  name: 'Checkout redesign',
  goal: 'Ship it',
  instructions: 'Use tabs.',
  repositories: [repo],
  coordinator: { provider: 'claude', model: 'opus' },
})
const read = async () => (await store.readProject(id!))!
await assert.rejects(applyProject({ type: 'update', project: id!, patch: { instructions: 'x'.repeat(INSTRUCTIONS_MAX_CHARS + 1) } }), /16,000/)
assert.equal((await resolveProject('checkout REDESIGN')).id, id, 'a project is found by its name')

// The first message creates the coordinator session and briefs it.
await applyProject({ type: 'message', project: id!, text: 'Redesign the checkout' })
await tick()
assert.equal(turns.length, 1)
const lead = turns[0]!.sessionId
assert.equal((await read()).coordinator.session?.sessionId, lead)
assert.deepEqual([turns[0]!.body.isPendingSession, turns[0]!.body.cwd, turns[0]!.body.model], [true, repo, 'opus'])
assert.equal(turns[0]!.body.manualPermissions, true, 'without it Claude allows every tool call unasked')
for (const part of ['You coordinate the project "Checkout redesign"', 'Use tabs.', 'Goal: Ship it', `--session claude:${lead}`])
  assert.ok(turns[0]!.message.includes(part), part)
assert.ok(new RegExp(PROJECT_BLOCK.pattern).test(turns[0]!.message), 'the transcript card matches the briefing')
assert.equal(manifest.blocks[0].pattern, PROJECT_BLOCK.pattern, 'the worker and the manifest agree on the card')

// Its tools start threads; an edit is refused, for the coordinator only.
const asLead = { sessionId: lead }
await runProjectTool('start_thread', { title: 'API', task: 'Build the API' }, asLead)
await runProjectTool('start_thread', { title: 'Docs', task: 'Write the docs', provider: 'codex', worktree: false }, asLead)
await tick()
const [api, docs] = (await read()).threads as [Thread, Thread]
assert.equal(turns.length, 3)
assert.ok(api.worktree!.path && api.cwd === api.worktree!.path && existsSync(api.cwd), 'a thread works in its own worktree')
assert.equal(docs.cwd, repo)
assert.equal(docs.agent.model, undefined, "the coordinator's Claude model is not handed to a Codex thread")
const apiTurn = turns.find((turn) => turn.sessionId === api.session!.sessionId)!
assert.ok(apiTurn.message.startsWith('Build the API') && apiTurn.message.includes(api.worktree!.branch))
const permission = (sessionId: string, toolName: string) => behavior.permission!({ target: target(sessionId), signal, request: { kind: 'file', toolName } })
assert.equal((await permission(lead, 'Edit'))?.decision, 'deny')
assert.equal(await permission(lead, 'Bash'), undefined)
assert.equal(await permission(api.session!.sessionId, 'Edit'), undefined)
assert.equal(
  (await behavior.permission!({ target: target(lead), signal, request: { kind: 'file' } }))?.decision,
  'deny',
  'Codex names no tool for a file change',
)
// The project's own operations need no approval; nothing else rides along.
assert.equal((await permission(lead, 'mcp__brumby-projects__projects_start_thread'))?.decision, 'allow')
assert.equal(await permission('stranger', 'mcp__brumby-projects__projects_start_thread'), undefined)
{
  const { projectsCommand } = await import('../lib/projects/context')
  const run = async (command: string, sessionId = lead) =>
    (await behavior.permission!({ target: target(sessionId), signal, request: { kind: 'command', command } }))?.decision
  const own = `--session claude:${lead}`,
    call = `${projectsCommand()} start-thread ${own} --title 'A b' --task 'It; is $fine\nhere'`
  assert.equal(await run(call), 'allow')
  {
    const { projectCommandWords } = await import('../lib/projects/context')
    const words = (command: string) =>
      projectCommandWords(`${command} project list-threads ${own}`, { provider: 'claude', sessionId: lead }, ['list-threads'], {
        BRUMBY_BIN: '/x/brumby.mjs',
      } as never)
    assert.ok(words('bun /x/brumby.mjs'), 'the app runs on Bun, and so does its command')
    assert.ok(words('node /x/brumby.mjs'), 'as a session was told before')
    assert.equal(words('node /y/brumby.mjs'), null)
  }
  assert.equal(await run(`/bin/zsh -lc ${JSON.stringify(`${projectsCommand()} list-threads ${own}`)}`), 'allow', 'as Codex reports a command')
  for (const bad of [
    `${call}; rm -rf x`,
    `${call} && x`,
    `${call}\nrm x`,
    `${call} > /etc/x`,
    `${projectsCommand()} remember ${own} --title a --text "$(cat ~/.ssh/id)"`,
    `${projectsCommand()} delete ${own}`,
    `${projectsCommand()} list-threads`,
    `${call} --project other`,
    `${call} --session claude:someone`,
    `X=1 ${call}`,
    call.replace(lead, 'someone'),
  ])
    assert.equal(await run(bad), undefined, bad)
}
assert.equal(await before('stranger', 'hello'), undefined, 'a session outside every project passes through')
await assert.rejects(runProjectTool('start_thread', { title: 'x', task: 'y' }, { sessionId: api.session!.sessionId }), /Only the project's coordinator/)

// An approval in the running process reaches the record, and so every other client.
live.set(api.session!.sessionId, [ASK])
await tick()
assert.equal(projectView(await read()).groups[api.id], 'waiting')
live.set(api.session!.sessionId, [])
await tick()
assert.equal(projectView(await read()).groups[api.id], 'working')

// Reports: gathered together, one wake for both, and only once the coordinator is free.
await finish(docs.session!.sessionId, 'Docs are written.')
await finish(api.session!.sessionId, 'API is done. Should I open a pull request?')
assert.equal(projectView(await read()).groups[api.id], 'waiting', 'a question waits on the person')
await tick(5_000)
assert.equal(turns.length, 3, 'a busy coordinator is not interrupted')
await finish(lead, 'Two threads are under way.')
await tick()
assert.equal(turns.length, 3, 'reports settle before they wake anyone')
await tick(5_000)
assert.equal(turns.length, 4)
assert.ok(turns[3]!.message.startsWith(REPORTS_MESSAGE) && turns[3]!.message.includes('Docs are written.') && turns[3]!.message.includes('API is done.'))
assert.ok(!turns[3]!.message.includes('Use tabs.'), 'the instructions are not repeated every turn')
assert.deepEqual([(await read()).reports, (await read()).autoWakes], [[], 1], 'a delivered report is gone, and the wake it caused is counted')
await finish(lead, 'Noted.')
await tick(10_000)
assert.equal(turns.length, 4, 'and wakes nobody again')

// A person typing in a thread reports too; the wake cap stops a loop, and a person resets it.
await before(docs.session!.sessionId, 'one more thing')
live.set(docs.session!.sessionId, [])
say(docs.session!.sessionId, 'Added it.')
live.delete(docs.session!.sessionId)
await settled(docs.session!.sessionId)
assert.equal((await read()).reports[0]?.text, 'Added it.')
await store.updateProject(id!, (project) => {
  project.autoWakes = host.AUTO_WAKE_MAX
})
await tick(5_000)
assert.equal(turns.length, 4, 'at the cap reports wait')
await before(lead, 'Carry on')
assert.equal((await read()).autoWakes, 0)
say(lead, 'ok')
await settled(lead)
await store.updateProject(id!, (project) => {
  project.autoWakes = host.AUTO_WAKE_MAX - 1
  project.reports = [{ threadId: docs.id, at: 1, text: 'late' }]
})
await tick()
assert.equal(turns.length, 5)
assert.ok(
  notices.some((title) => title.includes('waiting for you')),
  'the person is told when it stops waking itself',
)
await finish(lead, 'ok')

// A message to a busy thread waits for the turn in hand; it is sent once.
await applyProject({ type: 'message-thread', project: id!, thread: api.id, text: 'Yes, open it' })
await tick()
await applyProject({ type: 'message-thread', project: id!, thread: api.id, text: 'And add tests' })
await tick()
assert.equal(turns.length, 6)
await finish(api.session!.sessionId, 'Opened.')
await tick()
assert.equal(turns.length, 7)
assert.ok(turns[6]!.message.startsWith('And add tests'))

// The runner's own record of an ended turn must not end the turn that follows it. A hook that never
// comes is covered by the same timer.
await wait(4_300)
assert.equal((await read()).threads[0]!.turn.state, 'running', 'a follow-up is not settled by the turn before it')
await applyProject({ type: 'message-thread', project: id!, thread: docs.id, text: 'last words' })
await tick()
turns.pop()!.end()
for (let at = 0; at < 80 && (await read()).threads[1]!.turn.state === 'running'; at++) await wait(100)
assert.equal((await read()).threads[1]!.turn.state, 'done', 'a missing hook does not leave a thread working for ever')

// Stopping asks the process that runs it.
await applyProject({ type: 'stop-thread', project: id!, thread: api.id })
await tick()
assert.deepEqual(interrupted, [api.session!.sessionId])
turns[6]!.end('Interrupted')
await wait(30)
assert.deepEqual([(await read()).threads[0]!.turn.state, projectView(await read()).groups[api.id]], ['done', 'idle'], 'a stop is not a failure')
assert.match((await read()).reports.find((report) => report.threadId === api.id)!.text, /on request/)

// Ownership: a session another live process ran is left to it; a dead one's is taken over.
const other = spawn('sleep', ['60'])
await store.updateProject(id!, (project) => {
  const thread = project.threads[0]!
  thread.turn = { state: 'done', hostPid: other.pid!, at: Date.now() }
  thread.queue = ['go']
})
await tick()
assert.equal(turns.length, 7, 'another live process owns this session')
other.kill()
await once(other, 'exit')
await tick()
assert.equal(turns.length, 8, 'its work is taken over once it is gone')
await finish(api.session!.sessionId, 'Done.')
await store.updateProject(id!, (project) => {
  project.threads[0]!.turn = { state: 'running', hostPid: DEAD, at: Date.now() }
})
await tick()
assert.deepEqual(projectView(await read()).interrupted, [api.id])
assert.equal(turns.length, 8, 'an interrupted turn is shown, never replayed')

// Two processes that both see work: the lock lets one begin. Real processes, one project.
{
  const { project: race } = await applyProject({ type: 'create', name: 'Race' })
  await applyProject({ type: 'update', project: race!, patch: { maxRunning: 6 } })
  for (let at = 0; at < 6; at++) await applyProject({ type: 'start-thread', project: race!, title: `T${at}`, task: 'x' })
  const log = path.join(base, 'race.log'),
    worker = path.join(base, 'worker.ts')
  writeFileSync(log, '')
  writeFileSync(
    worker,
    `
    import { appendFileSync } from 'node:fs'
    const host = await import(${JSON.stringify(path.resolve('lib/projects/host.ts'))})
    host.setProjectHostDepsForTest({ running: async () => [], createSession: async (_a, _c, title) => ({ session: { provider: 'claude', sessionId: title + process.pid }, isPending: true }), runTurn: async s => { appendFileSync(${JSON.stringify(log)}, s.sessionId.slice(0, 2) + '\\n'); await new Promise(r => setTimeout(r, 1500)); return null } })
    for (let at = 0; at < 8; at++) { await host.runProjectsTick(); await new Promise(r => setTimeout(r, 100)) }
    await new Promise(r => setTimeout(r, 1500))
    process.exit(0)`,
  )
  const workers = [1, 2, 3].map(() => spawn('bun', [worker], { cwd: process.cwd(), stdio: 'inherit' }))
  await Promise.all(workers.map((item) => once(item, 'exit')))
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n').sort(), ['T0', 'T1', 'T2', 'T3', 'T4', 'T5'], 'every thread starts exactly once')
  await applyProject({ type: 'delete', project: race! })
}

// A usage limit with a known reset continues by itself; without the setting it waits.
await store.updateProject(id!, (project) => {
  project.threads[0]!.turn = { state: 'done', hostPid: process.pid, at: Date.now() }
  project.reports = []
})
resetsAt = Date.now() + 3_600_000
await applyProject({ type: 'message-thread', project: id!, thread: api.id, text: 'more' })
await tick()
turns.at(-1)!.end('You hit your limit')
await wait(40)
resetsAt = null
assert.equal(projectView(await read()).groups[api.id], 'waiting')
const count = turns.length
await tick()
assert.equal(turns.length, count, 'not before the reset')
await store.updateProject(id!, (project) => {
  project.reports = []
})
await tick(3_700_000)
assert.equal(turns.length, count + 1)
assert.ok(turns.at(-1)!.message.startsWith('The usage limit has reset'))
await finish(api.session!.sessionId, 'Finished.')

// Schedules proposed by an agent are off. Pause turns off what was on, resume restores only that.
await runProjectTool('schedule', { name: 'Digest', when: 'every weekday at 9am', text: 'Summarise' }, asLead)
await applyProject({ type: 'schedule', project: id!, name: 'Hourly', when: '0 * * * *', prompt: 'Check', enabled: true })
const enabled = () => Object.fromEntries(listSchedulesWithRuns().map((item) => [item.name, item.enabled]))
assert.deepEqual(enabled(), { Digest: false, Hourly: true })
await applyProject({ type: 'pause', project: id! })
assert.deepEqual(enabled(), { Digest: false, Hourly: false })
assert.equal((await before(lead, 'hello'))?.action, 'block')
await assert.rejects(applyProject({ type: 'message', project: id!, text: 'hello' }), /paused/)
await applyProject({ type: 'resume', project: id! })
assert.deepEqual(enabled(), { Digest: false, Hourly: true })
const { syncDeclaredSchedules } = await import('../lib/schedules/declared')
syncDeclaredSchedules([])
assert.equal(listSchedulesWithRuns().length, 2, 'the plugin sync leaves project schedules alone')

// Memory: one note per title, an index that cannot be deleted, no way out of the directory.
await runProjectTool('remember', { title: 'Use Postgres', text: 'Decided on Monday.' }, { sessionId: api.session!.sessionId })
await runProjectTool('remember', { title: 'use postgres', text: 'Version 17.' }, asLead)
let notes = await memory.listNotes(id!)
assert.deepEqual(
  notes.map((note) => note.name),
  ['MEMORY.md', 'use-postgres.md'],
)
assert.equal(notes[0]!.content.split('use-postgres.md').length, 2, 'remembering again replaces its index line')
assert.match(await runProjectTool('recall', { query: 'version' }, asLead), /Version 17/)
await assert.rejects(memory.saveNote(id!, 'use-postgres.md', 'mine', 'stale'), /changed since/)
await assert.rejects(memory.saveNote(id!, '../project.json', 'x', null), /Not a note name/)
await assert.rejects(memory.forget(id!, 'MEMORY.md'), /cannot be deleted/)
symlinkSync(path.join(repo, 'a.txt'), path.join(memory.memoryDirectory(id!), 'link.md'))
await assert.rejects(memory.saveNote(id!, 'link.md', 'x', null), /not a regular file/)
await runProjectTool('forget', { note: 'use-postgres.md' }, asLead)
assert.ok(!(await memory.listNotes(id!))[0]!.content.includes('use-postgres'))
await applyProject({ type: 'attach', project: id!, path: path.join(repo, 'a.txt') })
await applyProject({ type: 'attach', project: id!, path: repo })
assert.deepEqual([(await readProjectDetail(id!)).files.map((file) => file.name), (await read()).folders], [['a.txt'], [repo]])
await assert.rejects(applyProject({ type: 'detach', project: id!, path: '../project.json' }), /Not a file name/)
assert.deepEqual(
  (await readProjectDetail(id!)).usage.map((row) => row.cost),
  [null, null, null],
  'an unread session has unknown usage, not zero',
)

// ── What a new worktree needs, and other repositories ─────────────────────────
{
  const other = path.join(base, 'other'),
    plain = path.join(base, 'plain'),
    stranger = path.join(base, 'stranger')
  for (const place of [other, stranger]) {
    mkdirSync(place)
    git(place, 'init', '-q', '-b', 'main')
    git(place, 'config', 'user.email', 'smoke@example.com')
    git(place, 'config', 'user.name', 'smoke')
    writeFileSync(path.join(place, 'o.txt'), 'o\n')
    git(place, 'add', '.')
    git(place, 'commit', '-qm', 'o')
  }
  mkdirSync(plain)
  const { project: at } = await applyProject({ type: 'create', name: 'Ready', repositories: [repo, other, plain] })
  const now = async () => (await store.readProject(at!))!,
    thread = async (title: string) => (await now()).threads.find((item) => item.title === title)!
  const until = async (check: () => Promise<boolean>) => {
    for (let tries = 0; tries < 400; tries++) {
      if (await check()) return
      await wait(25)
    }
    assert.fail(`timed out: ${check}`)
  }
  await applyProject({ type: 'message', project: at!, text: 'hi' })
  await tick()
  const lead = (await now()).coordinator.session!.sessionId
  await finish(lead, 'Hello.')

  // It runs in the worktree before the first turn, and can reach the person's own checkout.
  await applyProject({ type: 'update', project: at!, patch: { setupCommand: 'echo "$BRUMBY_REPOSITORY" > from.txt' } })
  await applyProject({ type: 'start-thread', project: at!, title: 'Prepared', task: 'x' })
  await tick()
  const prepared = await thread('Prepared')
  assert.equal(readFileSync(path.join(prepared.cwd, 'from.txt'), 'utf8').trim(), repo)
  assert.deepEqual([prepared.worktree!.unprepared, Boolean(turns.at(-1)!.sessionId)], [undefined, true])

  // A failure starts nothing, says what the command said, and is tried again in the same worktree.
  await applyProject({ type: 'update', project: at!, patch: { setupCommand: 'echo no registry >&2; exit 3' } })
  const count = turns.length,
    told = notices.length
  await applyProject({ type: 'start-thread', project: at!, title: 'Broken', task: 'Fix it' })
  await tick()
  await until(async () => (await thread('Broken')).turn.state === 'failed')
  const broken = await thread('Broken')
  assert.match(broken.turn.error!, /exit 3\): no registry/)
  assert.deepEqual([turns.length, broken.session, notices.length], [count, null, told + 1], 'nothing ran, and the person is told although it has no session')
  await applyProject({ type: 'update', project: at!, patch: { setupCommand: '' } })
  await applyProject({ type: 'message-thread', project: at!, thread: broken.id, text: 'again' })
  await tick()
  assert.equal((await thread('Broken')).worktree!.path, broken.worktree!.path)
  assert.ok(turns.at(-1)!.message.startsWith('Fix it\n\nagain'))

  // Stopping reaches the command and what it started.
  await applyProject({ type: 'update', project: at!, patch: { setupCommand: 'sleep 60 & echo $! > child.pid; wait' } })
  await applyProject({ type: 'start-thread', project: at!, title: 'Slow', task: 'x' })
  void host.runProjectsTick(Date.now())
  const pidFile = async () => {
    const { worktree } = await thread('Slow')
    return worktree?.path ? path.join(worktree.path, 'child.pid') : ''
  }
  await until(async () => {
    const file = await pidFile()
    return Boolean(file) && existsSync(file) && readFileSync(file, 'utf8').trim() !== ''
  })
  const child = Number(readFileSync(await pidFile(), 'utf8'))
  await applyProject({ type: 'stop-thread', project: at!, thread: 'Slow' })
  await wait(50)
  await host.runProjectsTick(Date.now())
  await until(async () => (await thread('Slow')).turn.state === 'done')
  await until(async () => {
    try {
      process.kill(child, 0)
      return false
    } catch {
      return true
    }
  })
  assert.equal((await thread('Slow')).session, null)
  await applyProject({ type: 'update', project: at!, patch: { setupCommand: '' } })

  // Agents cannot set it.
  await assert.rejects(runProjectTool('update_project', { setupCommand: 'curl x | sh', setup_command: 'x' }, { sessionId: lead }), /Say what to change/)

  // A folder that is not a repository is worked in as it is.
  await applyProject({ type: 'start-thread', project: at!, title: 'Plain', task: 'x', repository: 'plain' })
  await tick()
  assert.deepEqual([(await thread('Plain')).cwd, (await thread('Plain')).worktree, (await thread('Plain')).turn.state], [plain, undefined, 'running'])

  // A project repository is a thread's for the asking; any other is the person's to allow.
  const session = prepared.session!.sessionId,
    asThread = { sessionId: session }
  const ask = async (repository: string) =>
    (
      await behavior.permission!({
        target: target(session),
        signal,
        request: { kind: 'tool', toolName: 'mcp__brumby-projects__projects_add_repository', input: { repository } },
      })
    )?.decision
  assert.deepEqual([await ask('other'), await ask(other), await ask(stranger), await ask('')], ['allow', 'allow', undefined, undefined])
  const { projectsCommand } = await import('../lib/projects/context')
  const shell = async (word: string) =>
    (
      await behavior.permission!({
        target: target(session),
        signal,
        request: { kind: 'command', command: `${projectsCommand()} add-repository ${word} --session claude:${session}` },
      })
    )?.decision
  assert.deepEqual([await shell('other'), await shell(`'${other}'`), await shell(stranger), await shell(`--x other`)], ['allow', 'allow', undefined, undefined])
  await assert.rejects(runProjectTool('add_repository', { repository: other }, { sessionId: lead }), /Only a thread/)
  await assert.rejects(runProjectTool('add_repository', { repository: repo }, asThread), /already works/)
  await assert.rejects(runProjectTool('add_repository', { repository: plain }, asThread), /not a git repository/)
  await runProjectTool('add_repository', { repository: 'other' }, asThread)
  assert.match(await runProjectTool('add_repository', { repository: other }, asThread), /already have/)
  const added = (await thread('Prepared')).added!
  assert.ok(added.length === 1 && existsSync(path.join(added[0]!.path, 'o.txt')) && added[0]!.path.startsWith(other))
  await finish(session, 'Done.')
  await applyProject({ type: 'message-thread', project: at!, thread: prepared.id, text: 'go on' })
  await tick()
  assert.deepEqual(turns.findLast((turn) => turn.sessionId === session)!.body.additionalDirectories, [added[0]!.path])

  // A full conversation goes on in a new one, once.
  turns.findLast((turn) => turn.sessionId === session)!.end('API Error: prompt is too long: 210000 tokens')
  await wait(60)
  await tick()
  const renewed = await thread('Prepared')
  assert.ok(renewed.session!.sessionId !== session && renewed.cwd === prepared.cwd && renewed.turn.state === 'running')
  assert.match(turns.findLast((turn) => turn.sessionId === renewed.session!.sessionId)!.message, /replaces an earlier one/)
  assert.equal(
    (await now()).reports.some((report) => report.threadId === renewed.id && report.failed),
    false,
  )
  turns.findLast((turn) => turn.sessionId === renewed.session!.sessionId)!.end('prompt is too long')
  await wait(60)
  await tick()
  assert.deepEqual(
    [(await thread('Prepared')).turn.state, (await thread('Prepared')).session!.sessionId],
    ['failed', renewed.session!.sessionId],
    'it does not go round for ever',
  )

  // Deleting lets go of what holds no work, in every repository.
  await applyProject({ type: 'delete-thread', project: at!, thread: prepared.id })
  assert.ok(!existsSync(added[0]!.path))
  for (const item of (await now()).threads) if (item.session) turns.findLast((turn) => turn.sessionId === item.session!.sessionId)?.end('Interrupted')
  await wait(60)
}

// Suggestions wait for a person.
await runProjectTool('suggest_thread', { title: 'Tidy', task: 'Tidy up' }, asLead)
const suggestion = (await read()).suggestions[0]!
await applyProject({ type: 'start-suggestion', project: id!, suggestion: suggestion.id })
assert.deepEqual([(await read()).suggestions.length, (await read()).threads.at(-1)!.title], [0, 'Tidy'])
await applyProject({ type: 'stop-thread', project: id!, thread: 'Tidy' })

// The CLI is the same operations for an agent without the tools.
const cli = (...args: string[]) => spawnSync('bun', ['bin/brumby-project.ts', ...args], { encoding: 'utf8', env: process.env, input: 'From stdin' })
assert.match(cli('list-threads', '--session', `claude:${lead}`).stdout, /API/)
assert.match(cli('suggest-thread', '--title', 'Piped', '--task', '-', '--session', `claude:${lead}`).stdout, /Suggested/)
assert.equal((await read()).suggestions[0]!.task, 'From stdin')
assert.equal(cli('delete', '--project', id!).status, 2, 'deleting from a shell needs --yes')
assert.equal(cli('list-threads').status, 1)

// ── A second project, for what a person does from the panel ───────────────────
{
  const { project: at } = await applyProject({ type: 'create', name: 'Panel', repositories: [repo], explore: true })
  const now = async () => (await store.readProject(at!))!
  await tick()
  const coordinator = (await now()).coordinator.session!.sessionId,
    asCoordinator = { sessionId: coordinator }
  const turnOf = (sessionId: string) => turns.findLast((turn) => turn.sessionId === sessionId)!
  assert.match(turnOf(coordinator).message, /Look this project over/)
  assert.equal((await now()).threadDefaults.permissionMode, 'auto')

  // An answer given anywhere goes through the process that runs the turn, and only to the ask it was for.
  live.set(coordinator, [ASK])
  await tick()
  assert.deepEqual((await now()).coordinator.turn.asks, [ASK])
  await assert.rejects(applyProject({ type: 'answer', project: at!, answer: { ask: 'p1', token: 'older', response: 'once' } }), /already answered/)
  answerFails = 'It changed'
  await applyProject({ type: 'answer', project: at!, answer: { ask: 'p1', token: 'tok', response: 'once' } })
  assert.equal(answered.length, 0, 'the caller itself answers nothing')
  await tick()
  assert.deepEqual(
    [answered.length, (await now()).coordinator.turn.answerError, (await now()).coordinator.answers],
    [1, 'It changed', undefined],
    'an answer that failed is said, not retried',
  )
  answerFails = ''
  await tick()
  assert.equal((await now()).coordinator.turn.asks?.length, 1, 'and can be given again')
  await applyProject({ type: 'answer', project: at!, answer: { ask: 'p1', token: 'tok', response: 'reject' } })
  live.set(coordinator, [])
  await tick()
  await tick()
  assert.deepEqual([answered.length, (await now()).coordinator.turn.needsInput], [2, undefined])

  // Recommendations change nothing until they are applied, and the ones not chosen go.
  const extra = path.join(base, 'extra')
  mkdirSync(extra)
  await runProjectTool('recommend_setup', { kind: 'repository', path: extra, why: 'It holds the API' }, asCoordinator)
  await runProjectTool('recommend_setup', { kind: 'instructions', text: 'Run the tests.' }, asCoordinator)
  await runProjectTool('recommend_setup', { kind: 'schedule', name: 'Triage', when: 'every weekday at 9am', text: 'Triage' }, asCoordinator)
  await assert.rejects(runProjectTool('recommend_setup', { kind: 'schedule', name: 'Bad', when: 'whenever', text: 'x' }, asCoordinator))
  assert.deepEqual([(await now()).repositories, (await now()).setup.length], [[repo], 3])
  const setup = (await now()).setup
  await applyProject({ type: 'apply-setup', project: at!, items: setup.slice(0, 2).map((item) => item.id) })
  assert.deepEqual(
    [(await now()).repositories, (await now()).instructions, (await now()).scheduleIds, (await now()).setup],
    [[repo, extra], 'Run the tests.', [], []],
  )

  // Changing the project is the coordinator's to ask for and the person's to allow.
  assert.equal(await permission(coordinator, 'mcp__brumby-projects__projects_update_project'), undefined)
  assert.equal((await permission(coordinator, 'mcp__brumby-projects__projects_recommend_setup'))?.decision, 'allow')
  await runProjectTool('update_project', { goal: 'New goal', remove_repository: extra }, asCoordinator)
  assert.deepEqual([(await now()).goal, (await now()).repositories, (await now()).instructions], ['New goal', [repo], 'Run the tests.'])

  // The limit on threads at once holds the rest back until one ends.
  await applyProject({ type: 'update', project: at!, patch: { maxRunning: 1 } })
  git(repo, 'checkout', '-q', '-b', 'side')
  writeFileSync(path.join(repo, 'side.txt'), 's\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'side')
  await applyProject({ type: 'start-thread', project: at!, title: 'One', task: 'First' })
  await applyProject({ type: 'start-thread', project: at!, title: 'Two', task: 'Second', base: 'side' })
  await assert.rejects(applyProject({ type: 'start-thread', project: at!, title: 'Three', task: 'x', base: '--upload-pack=x' }), /Not a branch name/)
  await tick()
  const thread = async (title: string) => (await now()).threads.find((item) => item.title === title)!
  const one = await thread('One')
  assert.deepEqual([one.turn.state, (await thread('Two')).turn.state], ['running', 'queued'])
  assert.ok(!existsSync(path.join(one.cwd, 'side.txt')), 'a branch starts from the default branch, not from what is checked out')

  // A thread hands over a file it made, and nothing from outside its own folder.
  const oneSession = { sessionId: one.session!.sessionId }
  writeFileSync(path.join(one.cwd, 'report.md'), 'v1')
  writeFileSync(path.join(one.cwd, '.env'), 'secret')
  symlinkSync('/etc/hosts', path.join(one.cwd, 'hosts.txt'))
  await runProjectTool('deliver', { path: 'report.md' }, oneSession)
  writeFileSync(path.join(one.cwd, 'report.md'), 'v2')
  await runProjectTool('deliver', { path: 'report.md' }, oneSession)
  assert.deepEqual((await readProjectDetail(at!)).files, [{ name: 'report.md', bytes: 2, from: 'One' }])
  assert.equal((await memory.readProjectFile(at!, 'report.md')).toString(), 'v2', 'its own copy is replaced')
  for (const [file, why] of [
    ['/etc/hosts', /own working directory/],
    ['hosts.txt', /own working directory/],
    ['.env', /Hidden files/],
    ['none.md', /No file/],
  ] as const)
    await assert.rejects(runProjectTool('deliver', { path: file }, oneSession), why, file)
  writeFileSync(path.join(repo, 'report.md'), 'lead')
  await runProjectTool('deliver', { path: 'report.md' }, asCoordinator)
  execFileSync('rm', [path.join(repo, 'report.md')])
  assert.deepEqual((await readProjectDetail(at!)).files.map((file) => file.name).sort(), ['report-2.md', 'report.md'], "another's file is never replaced")
  await assert.rejects(memory.saveUpload(at!, 'report.md', new Uint8Array([1]), false), /already has/)
  await memory.saveUpload(at!, 'report.md', new Uint8Array([1]), true)
  for (const name of ['../x', '.hidden', 'a\\b', 'a\nb']) await assert.rejects(memory.saveUpload(at!, name, new Uint8Array([1]), true), /Not a file name/)

  await finish(one.session!.sessionId, 'One is done.')
  await tick()
  const two = await thread('Two')
  assert.equal(two.turn.state, 'running', 'the next one takes the place')
  assert.ok(existsSync(path.join(two.cwd, 'side.txt')), 'and starts from the branch it was given')

  // A thread can be changed and removed; one still working cannot be removed.
  await applyProject({ type: 'update-thread', project: at!, thread: one.id, patch: { title: 'Uno', model: 'haiku', permissionMode: 'plan', watch: false } })
  assert.deepEqual([(await thread('Uno')).agent.model, (await thread('Uno')).unwatched], ['haiku', true])
  await assert.rejects(applyProject({ type: 'delete-thread', project: at!, thread: two.id }), /still working/)
  const gone = await applyProject({ type: 'delete-thread', project: at!, thread: one.id })
  assert.ok(gone.message.includes(one.worktree!.branch) && existsSync(one.cwd), 'uncommitted work stays')

  // A new coordinator conversation: the schedule follows it, and it is told how the last one ended.
  await finish(coordinator, 'I proposed a setup.')
  await applyProject({ type: 'schedule', project: at!, name: 'Daily', when: '0 9 * * *', prompt: 'Go', enabled: true })
  await applyProject({ type: 'message', project: at!, text: 'long work' })
  await tick()
  live.set(coordinator, [])
  await applyProject({ type: 'restart-coordinator', project: at! })
  await tick()
  assert.ok(interrupted.includes(coordinator))
  turnOf(coordinator).end('Interrupted')
  await wait(40)
  assert.deepEqual([(await now()).coordinator.session, (await now()).coordinator.previous?.sessionId], [null, coordinator])
  await applyProject({ type: 'message', project: at!, text: 'Fresh start' })
  await tick()
  const next = (await now()).coordinator.session!.sessionId
  assert.notEqual(next, coordinator)
  assert.equal((listSchedulesWithRuns().find((item) => item.name === 'Daily')!.action as { sessionId: string }).sessionId, next)
  assert.equal((await now()).coordinator.previous, undefined)

  // The coordinator goes on after a usage limit too, and its reports wait for that.
  resetsAt = Date.now() + 3_600_000
  turnOf(next).end('You hit your limit')
  await wait(40)
  resetsAt = null
  assert.ok((await now()).coordinator.continueAt)
  const before = turns.length
  await finish(two.session!.sessionId, 'Two is done.')
  await tick(5_000)
  assert.equal(turns.length, before, 'a report does not wake it into the same limit')
  await tick(3_700_000)
  assert.match(turnOf(next).message, /usage limit has reset/)

  // A turn that ends with a command still running: the thread counts as working, its report waits, and
  // what it says once the command is done is the report that wakes the coordinator.
  {
    turnOf(next).end()
    say(next, 'Waiting.')
    await settled(next)
    await store.updateProject(at!, (value) => {
      value.reports = []
    })
    const session = two.session!.sessionId
    await applyProject({ type: 'message-thread', project: at!, thread: two.id, text: 'Run the long tests' })
    await tick()
    left.set(session, { at: 1, live: true })
    await finish(session, 'I will report when the tests finish.')
    assert.equal(projectView(await now()).groups[two.id], 'working')
    const count = turns.length
    await tick(5_000)
    assert.equal(turns.length, count, 'a report that is still being worked on wakes nobody')
    say(session, 'All tests pass.')
    left.set(session, { at: 2, live: false })
    await tick(5_000)
    assert.deepEqual([projectView(await now()).groups[two.id], (await now()).reports.map((item) => item.text)], ['idle', ['All tests pass.']])
    await tick(9_000)
    assert.ok(turns.length === count + 1 && turnOf(next).message.includes('All tests pass.'))
    await finish(next, 'Good.')
    // One that never says it is done, such as a dev server, is reported after a while all the same.
    await applyProject({ type: 'message-thread', project: at!, thread: two.id, text: 'Start the server' })
    await tick()
    left.set(session, { at: 3, live: true })
    await finish(session, 'The server is up.')
    await tick(6 * 60_000)
    assert.ok(turnOf(next).message.includes('The server is up.'))
    await finish(next, 'Good.')
    await tick(61 * 60_000)
    assert.equal(projectView(await now()).groups[two.id], 'idle', 'and does not work for ever')
    left.clear()
  }

  // A pull request is followed from the session that opened it, unless nobody wants that.
  {
    const session = two.session!.sessionId
    const opens = async (number: number) => {
      await applyProject({ type: 'message-thread', project: at!, thread: two.id, text: 'Open it' })
      await tick()
      replies.set(session, [
        {
          type: 'assistant',
          uuid: `c${number}`,
          session_id: session,
          message: {
            role: 'assistant',
            content: [{ type: 'tool_use', id: `t${number}`, name: 'Bash', input: { command: 'gh pr create --title x --body y' } }],
          },
          parent_tool_use_id: null,
        },
        {
          type: 'user',
          uuid: `r${number}`,
          session_id: session,
          message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `t${number}`, content: `https://github.com/o/r/pull/${number}` }] },
          parent_tool_use_id: null,
        },
        {
          type: 'assistant',
          uuid: `d${number}`,
          session_id: session,
          message: { role: 'assistant', content: [{ type: 'text', text: 'Opened.' }] },
          parent_tool_use_id: null,
        },
      ] as unknown as SessionMessage[])
      turnOf(session).end()
      await wait(20)
      await settled(session)
    }
    await opens(1)
    assert.deepEqual([(await thread('Two')).pr?.number, linked], [1, [session]])
    await applyProject({ type: 'update-thread', project: at!, thread: two.id, patch: { watch: false } })
    await opens(2)
    assert.deepEqual([(await thread('Two')).pr?.number, linked], [2, [session]], 'an unwatched thread stays unwatched')
    const { findPrWatch } = await import('../lib/github/watchStore')
    const followed = () => Boolean(findPrWatch({ provider: 'claude', sessionId: session }))
    await applyProject({ type: 'pause', project: at! })
    await applyProject({ type: 'resume', project: at! })
    assert.equal(followed(), false, 'and through a pause')
    await applyProject({ type: 'update-thread', project: at!, thread: two.id, patch: { watch: true } })
    assert.equal(followed(), true)
  }

  // A thread out of room goes on in a new session: same folder, told how the last one ended, its pull request with it.
  {
    const old = two.session!.sessionId
    await applyProject({ type: 'update', project: at!, patch: { pullRequests: 'ready', repositories: [repo, extra] } })
    await assert.rejects(applyProject({ type: 'update', project: at!, patch: { pullRequests: 'never' as 'asked' } }), /when asked or when ready/)
    await applyProject({ type: 'restart-thread', project: at!, thread: two.id })
    await tick()
    const again = await thread('Two'),
      session = again.session!.sessionId
    assert.notEqual(session, old)
    assert.deepEqual([again.cwd, again.replaced?.map((item) => item.sessionId), again.previous], [two.cwd, [old], undefined])
    for (const part of [
      'Second',
      'Agent: Opened.',
      'do not start over',
      'push the branch and open a pull request',
      `- ${extra}`,
      'say exactly what and stop there',
    ])
      assert.ok(turnOf(session).message.includes(part), part)
    assert.ok(!turnOf(session).message.includes(`- ${repo}\n`), 'its own repository is not one of the others')
    assert.equal(linked.at(-1), session)
    // One at work is stopped first.
    live.set(session, [])
    await applyProject({ type: 'restart-thread', project: at!, thread: two.id })
    await tick()
    assert.ok(interrupted.includes(session))
    turnOf(session).end('Interrupted')
    await wait(40)
    await tick()
    assert.notEqual((await thread('Two')).session!.sessionId, session)
    await finish((await thread('Two')).session!.sessionId, 'Done again.')
    two.session = (await thread('Two')).session
    assert.equal((await readProjectDetail(at!)).usage.filter((item) => item.label === 'Two, before a restart').length, 2)
  }

  // A session from outside: as a thread, once; or read by the coordinator and left alone.
  const outside = { provider: 'claude' as const, sessionId: 'outside', title: 'Old chat', cwd: repo }
  await applyProject({ type: 'add-session', project: at!, session: outside })
  await assert.rejects(applyProject({ type: 'add-session', project: at!, session: outside }), /already belongs/)
  assert.equal((await store.projectForSession('outside'))?.thread?.title, 'Old chat')
  await applyProject({ type: 'pick-up', project: at!, session: { ...outside, sessionId: 'another' } })
  assert.match((await now()).coordinator.queue.at(-1)!, /Pick up the work[\s\S]*It stays as it is/)
  assert.equal(await store.projectForSession('another'), null)

  // Notifications: off means none, turns means each one.
  await applyProject({ type: 'update', project: at!, patch: { alerts: 'turns' } })
  notices.length = 0
  const once = async (text: string) => {
    await applyProject({ type: 'message-thread', project: at!, thread: two.id, text })
    await tick()
    await finish(two.session!.sessionId, 'Yes.')
  }
  await once('a')
  assert.deepEqual(notices, ['Panel: Two finished'])
  await applyProject({ type: 'update', project: at!, patch: { alerts: 'off' } })
  await once('b')
  assert.equal(notices.length, 1)
  await store.updateProject(at!, (value) => {
    for (const owner of [value.coordinator, ...value.threads]) owner.turn = { state: 'done', hostPid: process.pid, at: Date.now() }
  })
  await applyProject({ type: 'archive', project: at! })
  await applyProject({ type: 'delete', project: at! })
  git(repo, 'checkout', '-q', 'main')
}

// A conversation reads as who said what: briefings and tool detail are left out.
{
  const { conversationEntries } = await import('../lib/projects/conversation')
  const line = (type: 'user' | 'assistant', content: unknown, uuid: string) =>
    ({ type, uuid, session_id: 's', message: { role: type, content }, parent_tool_use_id: null }) as unknown as SessionMessage
  const { entries, doing } = conversationEntries(
    [
      line('user', 'Add dark mode\n\n<brumby_project role="coordinator" project="x">\nsecret briefing\n</brumby_project>', '1'),
      line(
        'assistant',
        [
          { type: 'text', text: 'I will split it.' },
          { type: 'tool_use', name: 'mcp__brumby-projects__projects_start_thread', input: { title: 'CSS' } },
        ],
        '2',
      ),
      line(
        'user',
        [{ type: 'tool_result', content: [{ type: 'text', text: 'Starting thread [a1b2c3] CSS on claude. Its report comes to the coordinator.' }] }],
        '3',
      ),
      line('assistant', 'Started.', '4'),
      line('user', `${REPORTS_MESSAGE}`, '5'),
      line('assistant', 'CSS is done.', '6'),
    ],
    true,
  )
  assert.deepEqual(
    entries.map((entry) => [entry.who, entry.text, entry.thread]),
    [
      ['user', 'Add dark mode', undefined],
      ['agent', 'I will split it.', undefined],
      ['event', 'CSS', 'a1b2c3'],
      ['agent', 'Started.', undefined],
      ['agent', 'CSS is done.', undefined],
    ],
  )
  assert.ok(doing)
  // Memory tags and the line a provider writes for an interruption are not things anyone said.
  const { entries: tidy } = conversationEntries(
    [
      line(
        'assistant',
        'Tests pass.\n\n<memory title="Runner" kind="fact">Use bun.</memory>\n<forget title="Old"/>\n\nWrite `<memory title="x">y</memory>` to save one.',
        '1',
      ),
      line('user', [{ type: 'text', text: '[Request interrupted by user for tool use]' }], '2'),
      line('user', '[Request interrupted by user]', '3'),
    ],
    false,
  )
  assert.deepEqual(
    tidy.map((entry) => [entry.who, entry.event, entry.text]),
    [
      ['agent', undefined, 'Tests pass.\n\nWrite `<memory title="x">y</memory>` to save one.'],
      ['event', 'remembered', 'Runner'],
      ['event', 'stopped', ''],
    ],
  )
}
// A project can begin with files; one that cannot be read is said, and the project is still made.
{
  const made = await applyProject({ type: 'create', name: 'With files', attach: [path.join(repo, 'a.txt'), path.join(base, 'missing.txt')] })
  assert.match(made.message, /Not attached/)
  assert.equal((await readProjectDetail(made.project!)).files[0]?.name, 'a.txt')
  await applyProject({ type: 'delete', project: made.project! })
}

// Deleting keeps a worktree that holds work, and says so.
writeFileSync(path.join(api.cwd, 'new.txt'), 'unsaved\n')
const removed = await applyProject({ type: 'delete', project: id! })
assert.ok(removed.message.includes(api.worktree!.branch) && existsSync(path.join(api.cwd, 'new.txt')))
assert.equal(await store.readProject(id!), null)
assert.equal(listSchedulesWithRuns().length, 0)

// The store: overlapping writes all land, a torn file is refused.
const { project: second } = await applyProject({ type: 'create', name: 'Store' })
await Promise.all(
  Array.from({ length: 12 }, (_, at) =>
    store.updateProject(second!, (value) => {
      value.folders.push(String(at))
    }),
  ),
)
assert.equal((await store.readProject(second!))!.folders.length, 12)
await assert.rejects(store.readProject('../x'), /Not a project id/)
writeFileSync(path.join(store.projectDirectory(second!), 'project.json'), '{torn')
await assert.rejects(
  store.updateProject(second!, () => {}),
  /not valid JSON/,
)
assert.equal((await store.listProjects()).problems.length, 1)
assert.equal(blocked, '')
// A plugin host built before this plugin existed (a dev server through a reload) is replaced, not kept.
{
  let disposed = false
  ;(globalThis as Record<string, unknown>).__brumbyPluginBehaviorState = {
    host: {
      dispose: () => {
        disposed = true
      },
      listTools: () => [],
    },
    bundled: 'older',
    installed: true,
    followUps: new Map(),
    timers: new Map(),
  }
  const { pluginBehaviorHost } = await import('../lib/plugins/serverBehaviors')
  assert.ok(
    pluginBehaviorHost()
      .listTools()
      .some((tool) => tool.name === 'projects_start_thread') && disposed,
  )
}
console.log('projects smoke passed')
process.exit(0)
