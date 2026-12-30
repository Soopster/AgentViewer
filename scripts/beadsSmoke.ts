// Beads: dependency rules, molecules, gates, the store (two processes on one board),
// the team bridge, agent tools and priming, and the CLI an agent drives.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'beads-')))
process.env.BRUMBY_BEADS_DIR = path.join(dir, 'home')
// The user's own plugin switches (beads may be disabled there) must not change what this tests.
process.env.BRUMBY_PLUGIN_SETTINGS = path.join(dir, 'plugins.json')
const repo = path.join(dir, 'repo')
execFileSync('git', ['init', '-q', repo])

const { indexBeads, readyBeads, graphLayout, boardColumns, rollup, parseQuickAdd, primeText } = await import('../lib/beads/model')
const { applyBeadOperation, importBeads } = await import('../lib/beads/operations')
const { drawGraph } = await import('../lib/beads/graphText')
const { applyToRepo, readBoardFile } = await import('../lib/beads/store')
const { distillFormula } = await import('../lib/beads/formulas')
const { BUILTIN_FORMULAS } = await import('../lib/beads/formulas')
const { epicPlaybook, applyTeamTasks } = await import('../lib/beads/coordinate')
const { parseRunPlaybook } = await import('../lib/agentProtocol')

const board: import('../lib/beads/model').BeadBoard = { version: 1, prefix: 'bd', issues: [], events: [] }
let now = Date.now()
const run = (operation: import('../lib/beads/operations').BeadOperation, by = 'me') =>
  applyBeadOperation(board, operation, { by, now: ++now, formulas: BUILTIN_FORMULAS })
const state = (id: string) => indexBeads(board.issues, now).state.get(id)

const a = run({ type: 'create', issue: { title: 'schema', priority: 1 } }).id!
const b = run({ type: 'create', issue: { title: 'api', blockedBy: [a] } }).id!
assert.equal(state(b), 'blocked')
assert.throws(() => run({ type: 'dep-add', id: a, on: b }), /cycle/, 'a cycle is refused')
assert.throws(() => run({ type: 'claim', id: b }), /blocked/)
run({ type: 'claim', id: a }, 'x')
assert.throws(() => run({ type: 'claim', id: a }, 'y'), /already claimed by x/)
assert.match(run({ type: 'close', id: a, reason: 'done' }).message, new RegExp(`now ready: ${b}`))
assert.equal(state(b), 'ready')

// Two sessions of one provider share an assignee name, so the session holds the claim.
const shared = run({ type: 'create', issue: { title: 'shared' } }).id!
const mine = { provider: 'claude', sessionId: 'one', at: 1 },
  other = { provider: 'claude', sessionId: 'two', at: 1 }
run({ type: 'claim', id: shared, session: mine }, 'claude')
run({ type: 'claim', id: shared, session: mine }, 'claude')
assert.throws(() => run({ type: 'claim', id: shared, session: other }, 'claude'), /already claimed by claude in session one/)
assert.throws(() => run({ type: 'claim', id: shared }, 'claude'), /already claimed/)
run({ type: 'claim', id: shared, session: other, force: true }, 'claude')
run({ type: 'release', id: shared })
run({ type: 'claim', id: shared, session: mine }, 'claude')
run({ type: 'close', id: shared })
run({ type: 'reopen', id: shared })
run({ type: 'claim', id: shared, session: other }, 'claude')
run({ type: 'update', id: shared, patch: { assignee: 'you' } })
run({ type: 'claim', id: shared }, 'you')
run({ type: 'remove', id: shared })

// An imported file is held to the same rules as an operation.
const scratch = (): import('../lib/beads/model').BeadBoard => ({ version: 1, prefix: 'bd', issues: [], events: [] })
const issue = (id: string, extra: object = {}) => ({ id, title: id, ...extra })
const take = (...values: object[]) => importBeads(scratch(), values, { by: 'p', now })
assert.equal(take(issue('bd-a', { deps: [{ on: 'bd-b', type: 'blocks' }] }), issue('bd-b'), issue('bd-a')), 2)
assert.throws(() => take(issue('bd-a', { parent: 'bd-b' }), issue('bd-b', { parent: 'bd-a' })), /cycle/)
assert.throws(() => take(issue('bd-a', { parent: 'bd-a' })), /cycle/)
assert.throws(() => take(issue('bd-a', { deps: [{ on: 'bd-b', type: 'blocks' }] }), issue('bd-b', { deps: [{ on: 'bd-a', type: 'blocks' }] })), /cycle/)
assert.throws(() => take(issue('bd-a', { status: 'done' })), /status/)
assert.throws(() => take(issue('bd-a', { deps: [{ on: 'bd-b', type: 'needs' }] })), /dependency type/)
assert.throws(() => take(issue('bd-a', { type: 'story' })), /Unknown issue type/)
assert.throws(() => take(issue('nope')), /not an issue/)

// A conditional blocker lets its dependent run only after a failure.
const risky = run({ type: 'create', issue: { title: 'try' } }).id!,
  fallback = run({ type: 'create', issue: { title: 'fallback' } }).id!
run({ type: 'dep-add', id: fallback, on: risky, dep: 'conditional-blocks' })
run({ type: 'close', id: risky })
assert.equal(state(fallback), 'blocked')
run({ type: 'reopen', id: risky })
run({ type: 'close', id: risky, failed: true })
assert.equal(state(fallback), 'ready')

// A molecule: gates hold, a blocked parent holds its children, and the root closes with its last step.
const [root, design, approve, build, test, review] = run({ type: 'pour', formula: 'feature', vars: { name: 'search' } }).ids!
assert.equal(state(approve!), 'waiting')
assert.deepEqual(
  readyBeads(board.issues)
    .map((bead) => bead.id)
    .filter((id) => id.startsWith(root!)),
  [design],
)
const layout = graphLayout(board.issues, indexBeads(board.issues), { root })
assert.deepEqual(
  layout.layers.map((layer) => layer.length),
  [1, 1, 2, 1],
)
assert.equal(layout.critical.length, 4)
const drawn = drawGraph(layout, (id) => id).rows.map((row) => row.map((cell) => cell.text).join(''))
assert(drawn[0]!.includes('▶') && drawn.join('\n').includes('┬'), 'edges are drawn')

const play = epicPlaybook(board, root!)
parseRunPlaybook(play)
assert.deepEqual(
  play.phases.flatMap((phase) => phase.tasks.map((item) => item.key)),
  [design],
  'work behind a gate is not handed to a team',
)
run({ type: 'close', id: design! })
run({ type: 'close', id: approve! })
const next = epicPlaybook(board, root!)
parseRunPlaybook(next)
assert.deepEqual(
  next.phases.map((phase) => phase.tasks.length),
  [2, 1],
)
assert(
  applyTeamTasks(
    board,
    [
      { title: `[${build}] Build search`, status: 'completed', resultSummary: 'built' },
      { title: `[${test}] Test search`, status: 'in_progress', ownerAgentId: 'agent-1' },
    ],
    ++now,
  ),
)
assert.equal(state(build!), 'closed')
assert.equal(state(test!), 'active')
assert.equal(applyTeamTasks(board, [{ title: `[${build}] Build search`, status: 'completed' }], ++now), false, 'syncing twice changes nothing')
assert.equal(distillFormula(board.issues, root!, 'again').steps.length, 5)
assert.throws(() => run({ type: 'squash', id: root!, summary: 's' }), /Close every child/)
run({ type: 'close', id: test! })
run({ type: 'close', id: review! })
assert.equal(state(root!), 'closed', 'a molecule closes with its last step')
assert.equal(rollup(root!, indexBeads(board.issues)).closed, 5)
run({ type: 'squash', id: root!, summary: 'shipped' })
assert(!board.issues.some((bead) => bead.parent === root))
assert.deepEqual(parseQuickAdd('Fix it !0 #auth type:bug @bd-12ab'), { title: 'Fix it', priority: 0, labels: ['auth'], type: 'bug', parent: 'bd-12ab' })
assert(boardColumns(board.issues, indexBeads(board.issues)).closed.length > 0)
assert(primeText(board.issues, { command: 'x', cwd: '/r' }).length < 3000)

// A step blocked through its parent epic still lands in a later wave.
const top = run({ type: 'create', issue: { title: 'top', type: 'epic' } }).id!
const one = run({ type: 'create', issue: { title: 'one', type: 'epic', parent: top } }).id!,
  two = run({ type: 'create', issue: { title: 'two', type: 'epic', parent: top, blockedBy: [one] } }).id!
const x = run({ type: 'create', issue: { title: 'x', parent: one } }).id!,
  y = run({ type: 'create', issue: { title: 'y', parent: two } }).id!
const nested = epicPlaybook(board, top)
parseRunPlaybook(nested)
assert.deepEqual(
  nested.phases.map((phase) => phase.tasks.map((item) => item.key)),
  [[x], [y]],
)
assert.deepEqual(nested.phases[1]!.tasks[0]!.dependsOn, [x])

// The store: concurrent writers all land, and a refused operation writes nothing.
await Promise.all(Array.from({ length: 12 }, (_, at) => applyToRepo(repo, { type: 'create', issue: { title: `n${at}` } }, 'p')))
assert.equal((await readBoardFile(repo))!.issues.length, 12)
await assert.rejects(applyToRepo(repo, { type: 'create', issue: { title: '' } }, 'p'))
assert.equal((await readBoardFile(repo))!.issues.length, 12)

// Agent tools and the briefing.
const { behavior } = await import('../plugins/beads/server')
const signal = new AbortController().signal
const made = await behavior.tools!.create!({ title: 'from a tool', priority: 0 }, { signal, cwd: repo })
const id = /Created (bd-[a-f0-9]+)/.exec(String(made))![1]!
assert.match(String(await behavior.tools!.ready!({ limit: 1 }, { signal, cwd: repo })), new RegExp(id))
const turn = (message: string) => behavior.beforeTurn!({ target: { provider: 'claude', sessionId: 's1' } as never, body: { message, cwd: repo }, signal })
const first = (await turn('hello')) as unknown as { body: { message: string } }
assert(first.body.message.startsWith('hello') && first.body.message.includes('<brumby_beads>') && first.body.message.includes('--session claude:s1'))
assert.equal(await turn('again'), undefined, 'a session is briefed once')
assert.equal(await turn('/compact'), undefined)

// The CLI.
const cli = (...args: string[]) =>
  execFileSync(process.execPath, ['run', path.resolve('bin/brumby-beads.ts'), ...args, '--cwd', repo], { encoding: 'utf8', env: process.env })
cli('claim', id, '--as', 'agent')
assert.equal(JSON.parse(cli('show', id, '--json')).state, 'active')
assert.match(cli('close', id, '--reason', 'ok'), /Closed/)
const dump = cli('export')
writeFileSync(path.join(dir, 'dump.jsonl'), dump)
assert.match(cli('import', path.join(dir, 'dump.jsonl')), /Imported 0/)
assert.throws(() => cli('nonsense'))
// The transcript reads a board call however the launcher is spelled, and nothing else.
const { detectBeadActivities } = await import('../lib/beads/activity')
assert.deepEqual(
  detectBeadActivities('Bash', { command: 'node /x/bin/brumby.mjs beads claim bd-a1b2 --as claude' }, 'Claimed bd-a1b2').map((item) => [item.verb, item.id]),
  [['Claimed', 'bd-a1b2']],
)
assert.equal(detectBeadActivities('Bash', { command: 'brumby beads create "Fix it" --priority 1' }, 'Created bd-9f9f: Fix it')[0]!.id, 'bd-9f9f')
assert.equal(detectBeadActivities('mcp__brumby__beads_close', { id: 'bd-a1b2' }, 'Closed', true)[0]!.verb, 'Could not close')
for (const command of ['echo "brumby beads claim bd-a1b2"', 'grep beads claim src', 'git commit -m "beads close"'])
  assert.deepEqual(detectBeadActivities('Bash', { command }, ''), [], command)
const { formatBeadsTool } = await import('../tui/format/beads')
assert.match(
  formatBeadsTool({ toolUse: { name: 'Bash' }, result: { is_error: false } } as never, false, { command: 'brumby beads close bd-a1b2' }, 'Closed bd-a1b2')![0]!
    .text,
  /◈ Closed bd-a1b2/,
)

// `/beads <title>` and "issue from the last reply" reach the panel as a draft.
const { commands } = await import('../plugins/beads/commands')
const { takeBeadSeed } = await import('../plugins/beads/seed')
const ran: string[] = []
const context = (extra: Record<string, unknown>) =>
  ({
    target: { session: { provider: 'claude', sessionId: 's9' }, cwd: repo },
    signal,
    defer: () => () => {},
    services: { commands: { run: (id: string) => ran.push(id) }, notices: { show: () => {} }, ...extra },
  }) as never
await commands.handlers.open!({ ...(context({}) as object), input: { slash: { name: 'beads', arguments: ' Fix the flake ', draft: '' } } } as never)
assert.equal(takeBeadSeed()?.title, 'Fix the flake')
await commands.handlers.fromReply!(
  context({ transcript: { read: async () => [{ role: 'assistant', uuid: 'a', blocks: [{ type: 'text', text: '## **Retry** is broken\nDetails.' }] }] } }),
)
const draft = takeBeadSeed()!
assert.equal(draft.title, 'Retry is broken')
assert(draft.description.includes('Details.'))
assert.equal(draft.session?.sessionId, 's9')
assert.deepEqual(ran, ['beads', 'beads'])

// Session marks and distilling a molecule.
const { readSessionMarks } = await import('../lib/beads/marks')
const linked = (await applyToRepo(repo, { type: 'create', issue: { title: 'linked' }, session: { provider: 'claude', sessionId: 's9', at: 1 } }, 'p')).result
  .id!
assert.deepEqual((await readSessionMarks()).find((mark) => mark.sessionId === 's9')?.ids, [linked])
await applyToRepo(repo, { type: 'close', id: linked }, 'p')
assert.equal(
  (await readSessionMarks()).find((mark) => mark.sessionId === 's9'),
  undefined,
)
const poured = (await applyToRepo(repo, { type: 'pour', formula: 'bugfix', vars: { name: 'x' } }, 'p')).result.ids![0]!
const { distillBead } = await import('../lib/beads/service')
assert.match((await distillBead(repo, poured, 'mine')).result.message, /mine\.formula\.json/)

// A claim left silent earns one follow-up; a comment, a question or an interrupt does not.
const say = (type: 'user' | 'assistant', content: string, at = Date.now()) =>
  ({
    type,
    uuid: `${type}-${at}`,
    session_id: 'c1',
    timestamp: new Date(at).toISOString(),
    message: { role: type, content },
    parent_tool_use_id: null,
  }) as never
const target = { provider: 'claude', sessionId: 'c1' } as never
const settle = (messages: never[], followUps = 0) => behavior.afterTurn!({ target, signal, followUps, readMessages: async () => messages })
const ask = (message: string) => behavior.beforeTurn!({ target, body: { message, cwd: repo }, signal })
assert(await ask('start'), 'first turn is briefed')
const held = (await applyToRepo(repo, { type: 'create', issue: { title: 'held work' } }, 'p')).result.id!
await behavior.tools!.claim!({ id: held }, { signal, cwd: repo, session: { provider: 'claude', sessionId: 'c1' } })
assert.equal((await readBoardFile(repo))!.issues.find((bead) => bead.id === held)!.sessions[0]!.sessionId, 'c1', 'an in-app claim links its session')
assert.equal(await settle([say('assistant', 'Which way do you want it?')]), undefined)
assert.equal(await settle([say('user', '[Request interrupted by user]')]), undefined)
assert.equal(await settle([say('assistant', 'Did some of it.')], 1), undefined)
const nudge = await settle([say('assistant', 'Did some of it.')])
assert(nudge && nudge.message.includes(held), 'a silent claim is followed up')
assert.equal(await settle([say('assistant', 'Did some of it.')]), undefined, 'only once per claim')
// Compaction since the briefing brings it back; one from before does not.
assert(await ask('go on'), 'the new link re-briefs')
assert.equal(await ask('again'), undefined)
const summary = 'This session is being continued from a previous conversation that ran out of context.'
await settle([say('user', summary, Date.now() - 3_600_000)])
assert.equal(await ask('again'), undefined)
await settle([say('user', summary, Date.now() + 1000)])
assert(await ask('after compaction'), 're-briefed after compaction')
await ask('/compact')
assert(await ask('after manual compact'))
const { compactedSince } = await import('../lib/beads/session')
for (const [type, content] of [
  ['assistant', 'Context compaction completed.'],
  ['assistant', 'Context compaction'],
] as const)
  assert(compactedSince([say(type, content)], 0))
assert(!compactedSince([say('assistant', 'We discussed Context compaction today')], 0))

// In-app Claude sessions are offered the tools, through the plugin host.
const { createClaudePluginMcpServers } = await import('../lib/claudePluginTools')
const servers = createClaudePluginMcpServers({ getSessionId: () => 'c2', getCwd: () => repo })
const instance = (servers['brumby-beads'] as unknown as { instance: any }).instance
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js')
const [near, far] = InMemoryTransport.createLinkedPair()
const client = new Client({ name: 'smoke', version: '1' })
await Promise.all([instance.connect(far), client.connect(near)])
const offered = (await client.listTools()).tools.map((item) => item.name)
assert(offered.includes('beads_ready') && offered.includes('beads_claim'), offered.join())
const target2 = (await applyToRepo(repo, { type: 'create', issue: { title: 'via mcp' } }, 'p')).result.id!
const called = (await client.callTool({ name: 'beads_claim', arguments: { id: target2 } })) as { content: Array<{ text: string }>; isError?: boolean }
assert(!called.isError, called.content[0]!.text)
assert.equal((await readBoardFile(repo))!.issues.find((bead) => bead.id === target2)!.sessions[0]!.sessionId, 'c2')

// A follow-up runs where the user's turn ran, or the agent's tools lose the repository.
const { applyPluginBeforeTurn, pluginFollowUpBody } = await import('../lib/plugins/serverBehaviors')
const followed = { provider: 'claude', sessionId: 'c3' } as never
await applyPluginBeforeTurn({ target: followed, signal, body: { message: '/noop', cwd: repo } })
assert.deepEqual(await pluginFollowUpBody(followed, 'beads', 'go'), { message: 'go', pluginFollowUp: 'beads', cwd: repo })

console.log('beadsSmoke: ok')
process.exit(0)
