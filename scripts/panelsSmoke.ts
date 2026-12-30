// Chat import, the session trash, friction issues and semantic search against
// real files and a local stand-in embeddings endpoint.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'

const root = mkdtempSync(path.join(tmpdir(), 'panels-'))
process.env.BRUMBY_ARCHIVE_DIR = path.join(root, 'archive')
const { chatImport, importChats, parseExport, readImports } = await import('../lib/panels/chatImport')
const { frictionIssues, frictionPatterns, issueFor } = await import('../lib/panels/frictionIssues')
const { addToTrash, withoutTrashed, readTrash } = await import('../lib/panels/trashStore')
const { applyProjectRules, mappedFolder, projectMap, readProjectRules } = await import('../lib/panels/projectMap')
const { compactionsOf, commitsOf } = await import('../bin/brumby-session-cli.mjs')
const { pruneMatches, sessionTrash } = await import('../lib/panels/sessionTrash')
const search = await import('../lib/panels/semanticSearch')

// Import: both formats, and a re-import changes nothing.
const claude = [
  {
    uuid: 'a',
    name: 'Pasta',
    updated_at: '2026-01-02T00:00:00Z',
    chat_messages: [
      { sender: 'human', text: 'How long should I boil fresh pasta?', created_at: '2026-01-02T00:00:00Z' },
      { sender: 'assistant', content: [{ type: 'text', text: 'Two to three minutes.' }] },
    ],
  },
]
const chatgpt = [
  {
    conversation_id: 'b',
    title: 'Tyres',
    update_time: 1_700_000_000,
    current_node: '2',
    mapping: {
      1: { message: { author: { role: 'user' }, content: { parts: ['What pressure for my bicycle tyres?'] } } },
      2: { parent: '1', message: { author: { role: 'assistant' }, content: { parts: ['About 80 psi.'] } } },
      branch: { parent: '1', message: { author: { role: 'assistant' }, content: { parts: ['abandoned branch'] } } },
    },
  },
]
const file = path.join(root, 'conversations.json')
writeFileSync(file, JSON.stringify([...claude, ...chatgpt]))
assert.deepEqual(await importChats(file), { added: 2, updated: 0, unchanged: 0 })
assert.deepEqual(await importChats(file), { added: 0, updated: 0, unchanged: 2 })
assert.ok(!JSON.stringify(await readImports()).includes('abandoned branch'))
assert.throws(() => parseExport([{ nothing: true }]))
const found = await chatImport.read({ panel: 'chat-import', query: 'bicycle' })
assert.deepEqual(
  found.rows.map((row) => row.label),
  ['Tyres'],
)

// Trash: hidden from listings until restored; prune needs a filter.
const session = { sessionId: 's1', provider: 'claude' as const, summary: 'x', lastModified: 1 }
await addToTrash([{ provider: 'claude', sessionId: 's1', title: 'x', cwd: null, at: 1 }])
assert.equal((await withoutTrashed([session, { ...session, sessionId: 's2' }])).length, 1)
const [key] = Object.keys(await readTrash())
await sessionTrash.act({ panel: 'session-trash', action: 'restore', id: key })
assert.equal((await withoutTrashed([session])).length, 1)
const record = {
  key: 'claude:s1',
  provider: 'claude',
  sessionId: 's1',
  title: 'Fix',
  cwd: '/repo',
  modified: 10,
  endedAt: 10,
  prompts: 3,
  friction: [
    { at: 1, kind: 'correction', text: 'no, line 12', uuid: 'm1' },
    { at: 2, kind: 'correction', text: 'no, line 40', uuid: 'm2' },
  ],
} as never
assert.throws(() => pruneMatches([record], {}))
assert.equal(pruneMatches([record], { project: 'repo', maxMessages: 2 }).length, 0)
assert.equal(pruneMatches([record], { project: 'repo', maxMessages: 3 }).length, 1)

// Friction: numbers do not split a pattern, secrets are not published.
const [pattern] = frictionPatterns([record])
assert.equal(pattern.count, 2)
const secret = ['ghp', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('_')
assert.ok(!JSON.stringify(issueFor({ ...pattern, text: `token ${secret}` })).includes(secret))
await assert.rejects(frictionIssues.act({ panel: 'friction-issues', action: 'link', id: pattern.id, value: 'not a url' }))

// Semantic search: nothing without an endpoint; the closest meaning ranks first.
await assert.rejects(search.semanticSearch('food'))
const words = ['pasta', 'tyres']
const server = createServer((request, response) => {
  let body = ''
  request.on('data', (chunk) => {
    body += chunk
  })
  request.on('end', () => {
    const { input } = JSON.parse(body) as { input: string[] }
    response.end(JSON.stringify({ data: input.map((text) => ({ embedding: words.map((word) => (text.toLowerCase().includes(word) ? 1 : 0.01)) })) }))
  })
})
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
await search.configureEmbeddings(`http://127.0.0.1:${(server.address() as AddressInfo).port} test-model`)
const built = await search.buildIndex()
assert.equal(built.done, 2)
assert.equal((await search.buildIndex()).total, 0, 'unchanged sessions are not embedded again')
const hits = await search.semanticSearchPanel.read({ panel: 'semantic-search', query: 'tyres' })
assert.equal(hits.rows[0].label, 'Tyres')
server.close()
console.log('Panels smoke: PASS')
// Project rules: the longest folder wins, a sibling with the same start does not match.
await projectMap.act({ panel: 'project-map', action: 'map', value: '/w/api/ = backend' })
await projectMap.act({ panel: 'project-map', action: 'map', value: '/w/api/docs=handbook' })
const rules = await readProjectRules()
assert.equal(mappedFolder('/w/api/src', rules), 'backend')
assert.equal(mappedFolder('/w/api/docs/a', rules), 'handbook')
assert.equal(mappedFolder('/w/api-old', rules), '/w/api-old')
assert.equal(applyProjectRules([{ cwd: '/w/api' } as never], rules)[0].cwd, 'backend')
await assert.rejects(projectMap.act({ panel: 'project-map', action: 'map', value: 'relative=x' }))
await projectMap.act({ panel: 'project-map', action: 'unmap', id: 'rule:/w/api' })
assert.deepEqual(
  (await readProjectRules()).map((rule) => rule.project),
  ['handbook'],
)

// Session commands: compactions by each provider's shape, commits by trailer or time.
const row = (type: string, text: string, at = '2026-01-01T00:00:00Z') => ({ type, uuid: text.slice(0, 4), timestamp: at, message: { content: text } })
assert.equal(
  compactionsOf([
    row('user', 'This session is being continued from a previous conversation.'),
    row('assistant', 'Context compaction completed.'),
    row('user', 'hello'),
  ]).length,
  2,
)
const repo = await mkdtemp(path.join(tmpdir(), 'brumby-commits-'))
const git = (...args: string[]) =>
  execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    stdio: 'pipe',
    env: { ...process.env, GIT_COMMITTER_DATE: args.includes('old') ? '2020-01-01T00:00:00Z' : '2026-01-01T00:30:00Z' },
  })
git('init', '-q')
git('commit', '-q', '--allow-empty', '-m', 'old\n\nAgent-Session: claude:abc')
git('commit', '-q', '--allow-empty', '-m', 'inside')
const commits = commitsOf(repo, 'abc', [row('user', 'a'), row('assistant', 'b', '2026-01-01T01:00:00Z')])
assert.deepEqual(
  commits.map((commit) => `${commit.subject}:${commit.evidence}`),
  ['old:trailer', 'inside:time'],
)
process.exit(0)
