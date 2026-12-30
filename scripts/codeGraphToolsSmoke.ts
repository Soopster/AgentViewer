// What agents see: the tool reports, their bounds and disambiguation, and the one-time turn note.
//   bun scripts/codeGraphToolsSmoke.ts
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'code-graph-tools-')))
const indexDir = path.join(scratch, 'index')
process.env.BRUMBY_CODE_GRAPH_DIR = indexDir
const makeRepo = (name: string, files: Record<string, string>) => {
  const dir = path.join(scratch, name)
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    writeFileSync(path.join(dir, file), text)
  }
  execFileSync('git', ['init', '-q'], { cwd: dir })
  execFileSync('git', ['add', '-A'], { cwd: dir })
  return dir
}
const repo = makeRepo('repo', {
  'a.ts': 'export class Order { place() { return validate(1) } }\nexport function validate(n: number) { return n }\n',
  'b.ts': 'export class Cart { place() { return new Order().place() } }\nexport function validate(n: string) { return n }\n',
  'c.cs': 'namespace Shop { public class Invoice { public void Send() { } } }\n',
})
const bare = makeRepo('bare', { 'x.ts': 'export function lonely() {}\n' })

const { runCodeGraphTool, bound, TOOL_RESULT_MAX_CHARS } = await import('../lib/codeGraph/tools')
const { codeGraphNote, CODE_GRAPH_TAG } = await import('../lib/codeGraph/recall')
const { syncCodeGraph, closeCodeGraphs } = await import('../lib/codeGraph/index')
const { manifest } = await import('../plugins/code-graph/manifest')
const { behavior } = await import('../plugins/code-graph/server')

// The manifest and the handlers are two lists of one tool set; a tool in one and not the other is a dead tool.
assert.deepEqual(Object.keys(behavior.tools!).sort(), manifest.tools.map((tool) => tool.name).sort())

await syncCodeGraph(repo)
const call = async (name: string, args: Record<string, string | number | boolean>) =>
  String(await behavior.tools![name](args, { signal: new AbortController().signal, cwd: repo }))

// Ambiguity is returned as a question, never resolved by picking one.
const ambiguous = await call('callers', { symbol: 'validate' })
assert.match(ambiguous, /matches 2 symbols/)
assert.ok(ambiguous.includes('- a.ts#validate') && ambiguous.includes('- b.ts#validate'), ambiguous)
assert.match(await call('callers', { symbol: 'a.ts#validate' }), /Callers of validate \(1\)[\s\S]*Order\.place/)
// `place` is two methods with different owners: also ambiguous, and the qualified form works.
assert.match(await call('callers', { symbol: 'place' }), /matches 2 symbols/)
const callers = await call('callers', { symbol: 'Order.place' })
assert.match(callers, /Callers of Order\.place \(1\)/)
assert.ok(callers.includes('Cart.place'))
assert.match(await call('callers', { symbol: 'Nope.thing' }), /No symbol "Nope\.thing"/)
assert.match(await call('callees', { symbol: 'Order.place' }), /validate/)
assert.match(await call('impact', { symbol: 'Order' }), /Cart\.place/)
assert.match(await call('node', { symbol: 'a.ts' }), /3 symbols/)
// A symbol reads as a header, location and usage line before its source; impact separates product code from tests.
assert.match(await call('node', { symbol: 'Order' }), /^Order \[\w+\]\n\S+:\d+/m)
assert.match(await call('impact', { symbol: 'Order' }), /Product code: \d+ symbols in \d+ files/)
assert.match(await call('path', { from: 'Cart.place', to: 'Order' }), /hops · weakest link/)
assert.match(await call('path', { from: 'Order', to: 'Order' }), /0 hops/)
assert.match(await call('subsystems', {}), /subsystems|No subsystems/)
assert.match(await call('changes', { base: '--evil' }), /not a usable git ref/)
assert.match(await call('node', { symbol: 'Shop.Invoice' }), /class Invoice/)
assert.match(await call('search', { query: 'invoice' }), /Shop\.Invoice \[class\]/)
assert.match(await call('status', {}), /3 files \(.*typescript 2.*csharp 1/)
await assert.rejects(() => call('callers', {}), /"symbol" is required/)
await assert.rejects(() => runCodeGraphTool('bogus', {}, repo), /Unknown code graph tool/)

// Bounded: an over-long result is cut and says so.
const cut = bound('x'.repeat(TOOL_RESULT_MAX_CHARS + 500))
assert.ok(cut.length < TOOL_RESULT_MAX_CHARS + 120 && /truncated/.test(cut))

// The turn note: structural questions in an indexed repo, once per session, never creating an index.
const ask = 'Where is Order.place defined and who calls it?'
const noted = await codeGraphNote(ask, 's1', repo)
assert.ok(noted?.includes(`<${CODE_GRAPH_TAG}>`) && noted.startsWith(ask) && noted.includes('code_graph_explore'))
assert.equal(await codeGraphNote(ask, 's1', repo), null, 'the second turn of a session is not told again')
assert.ok(await codeGraphNote(ask, 's2', repo), 'another session is')
assert.equal(await codeGraphNote('add a retry to the upload', 's3', repo), null, 'an ordinary request is left alone')
assert.equal(await codeGraphNote('/compact where is it called', 's4', repo), null, 'slash commands are left alone')
assert.equal(await codeGraphNote(`${ask}\n<${CODE_GRAPH_TAG}>x</${CODE_GRAPH_TAG}>`, 's5', repo), null, 'a message that already carries the note is left alone')
const before = readdirSync(indexDir).length
assert.equal(await codeGraphNote(ask, 's6', bare), null, 'a repository with no index gets no note')
assert.equal(readdirSync(indexDir).length, before, 'asking about an unindexed repository must not create its database')

// beforeTurn goes through the same note, with the turn's own cwd.
const patch = await behavior.beforeTurn!({
  body: { message: 'Who calls Cart.place?', cwd: repo },
  target: { provider: 'claude', sessionId: 'hook-1' },
  signal: new AbortController().signal,
} as never)
assert.ok(patch && patch.action === 'patch' && String((patch.body as { message: string }).message).includes(CODE_GRAPH_TAG))

await closeCodeGraphs()
assert.ok(existsSync(indexDir))
rmSync(scratch, { recursive: true, force: true })
console.log('codeGraphToolsSmoke: ok')
process.exit(0)
