// Recall, image text, machine sync, replicas, database upkeep and capture,
// against real files, a real SQLite database and local stand-in servers.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync, chmodSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ArchiveRecord } from '../lib/archive/types'
import type { SessionMessage } from '../lib/types'

const root = mkdtempSync(path.join(tmpdir(), 'archive-tools-'))
process.env.BRUMBY_ARCHIVE_DIR = path.join(root, 'archive')
const { extractEntries, readEntries, recall, recallBrief } = await import('../lib/panels/recall')
const { ocrImage, sessionImages } = await import('../lib/panels/imageSearch')
const { archiveSync, withOtherMachines } = await import('../lib/panels/archiveSync')
const { postgresSql, pushClickHouse } = await import('../lib/archive/replica')
const { checkDatabase, compactDatabase, databaseFiles } = await import('../lib/archive/maintenance')
const { captureRun, claudeArguments, readCodexEvents } = await import('../lib/archive/capture')

const message = (uuid: string, type: 'user' | 'assistant', content: unknown) =>
  ({ uuid, type, session_id: 's', message: { role: type, content } }) as unknown as SessionMessage

// Recall: only entries citing a real message are kept, once, and only accepted ones are briefed.
const secret = ['ghp', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('_')
const transcript = [message('m1', 'user', `Always run the smoke first. ${secret}`), message('m2', 'assistant', [{ type: 'text', text: 'Understood.' }])]
let prompted = ''
const ask = async (prompt: string) => {
  prompted = prompt
  return {
    entries: [
      { kind: 'preference', text: 'Run the smoke first', message: 0 },
      { kind: 'fact', text: 'Made up', message: 9 },
    ],
  }
}
const source = { provider: 'claude' as const, sessionId: 's' }
assert.equal(await extractEntries(source, transcript, '/repo', ask), 1)
assert.ok(!prompted.includes(secret), 'secrets never reach the model')
assert.equal(await extractEntries(source, transcript, '/repo', ask), 0)
const [entry] = await readEntries()
assert.equal(entry.messageUuid, 'm1')
assert.equal(recallBrief(await readEntries(), '/repo'), '')
await recall.act({ panel: 'session-recall', action: 'accept', id: entry.id })
assert.match(recallBrief(await readEntries(), '/repo/sub'), /Run the smoke first/)
assert.equal(recallBrief(await readEntries(), '/other'), '')

// Image text: inline images are found in content and tool results; tesseract reads one when installed.
const image = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }
assert.equal(sessionImages([message('a', 'user', [image]), message('b', 'user', [{ type: 'tool_result', content: [image] }])]).length, 2)
try {
  execFileSync('tesseract', ['--version'], { stdio: 'ignore' })
  assert.equal(typeof (await ocrImage({ uuid: 'a', mediaType: 'image/png', data: 'bm90IGFuIGltYWdl' }).catch(() => '')), 'string')
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
}

// Sync: another machine's records join the reports, ours win a clash.
const record = (key: string, title: string) =>
  ({
    key,
    provider: 'claude',
    sessionId: key,
    title,
    cwd: "/o'brien",
    startedAt: 0,
    endedAt: 1,
    prompts: 1,
    replies: 1,
    tools: {},
    health: { outcome: 'completed', archetype: 'quick', score: null, grade: '', compactions: 0 },
    usage: [],
    secrets: [],
  }) as unknown as ArchiveRecord
const shared = path.join(root, 'shared')
await archiveSync.act({ panel: 'archive-sync', action: 'configure', value: shared })
const { ARCHIVE_VERSION } = await import('../lib/archive/store')
writeFileSync(
  path.join(shared, 'brumby-laptop.json'),
  JSON.stringify({ version: ARCHIVE_VERSION, machine: 'laptop', at: 1, records: [record('a', 'theirs'), record('b', 'theirs')] }),
)
writeFileSync(path.join(shared, 'brumby-old.json'), JSON.stringify({ version: -1, records: [record('c', 'stale')] }))
assert.deepEqual(
  (await withOtherMachines([record('a', 'ours')])).map((r) => r.title),
  ['ours', 'theirs'],
)

// Replicas: quoting holds, and ClickHouse credentials travel as headers.
assert.match(postgresSql([record('a', 't')], 'box'), /'\/o''brien'/)
const seen: { url: string; key: unknown; body: string }[] = []
const server = createServer((request, response) => {
  let body = ''
  request.on('data', (chunk) => {
    body += chunk
  })
  request.on('end', () => {
    seen.push({ url: request.url ?? '', key: request.headers['x-clickhouse-key'], body })
    response.end()
  })
})
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
await pushClickHouse(`http://user:pw@127.0.0.1:${(server.address() as AddressInfo).port}/`, [record('a', 't')])
server.close()
assert.equal(seen.length, 2)
assert.equal(seen[1].key, 'pw')
assert.ok(!seen[1].url.includes('pw'))
assert.equal(JSON.parse(seen[1].body).project, "/o'brien")

// Databases: compaction frees pages and keeps rows.
const { DatabaseSync } = await (0, eval)('import("node:sqlite")').catch(() => ({ DatabaseSync: null }))
if (DatabaseSync) {
  const file = path.join(root, 'data', 'x.sqlite')
  execFileSync('mkdir', ['-p', path.dirname(file)])
  const db = new DatabaseSync(file)
  db.exec(
    "CREATE TABLE t(v TEXT); INSERT INTO t VALUES ('keep'); CREATE TABLE junk AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<2000) SELECT hex(randomblob(200)) AS v FROM n; DROP TABLE junk;",
  )
  db.close()
  assert.ok((await databaseFiles(path.dirname(file))).some((entry) => entry.path === file))
  const done = await compactDatabase(file)
  assert.ok(done.after < done.before)
  assert.equal(await checkDatabase(file), 'ok')
}

// Capture: a fresh session only, exact usage from the run's own output, its exit code kept.
assert.throws(() => claudeArguments(['claude', '-p', '--resume', 'x'], 'id'))
assert.throws(() => claudeArguments(['claude'], 'id'))
assert.deepEqual(claudeArguments(['claude', '-p', 'hi'], 'id'), ['claude', '--session-id', 'id', '-p', 'hi'])
assert.deepEqual(
  readCodexEvents([
    '{"type":"thread.started","thread_id":"t"}',
    'noise',
    '{"type":"turn.completed","usage":{"input_tokens":10,"cached_input_tokens":4,"output_tokens":3}}',
  ]).usage,
  { input: 6, output: 3, cacheRead: 4, cacheWrite: 0 },
)
const fake = path.join(root, 'codex')
writeFileSync(fake, `#!/bin/sh\necho '{"type":"turn.completed","usage":{"input_tokens":5,"output_tokens":2}}'\nexit 3\n`)
chmodSync(fake, 0o755)
const run = await captureRun('codex', [fake, 'exec', '--json'])
assert.equal(run.exitCode, 3)
assert.equal(run.usage?.output, 2)
assert.equal(run.costUsd, null, 'no model named, no price guessed')
assert.ok(readFileSync(fake))
// Other agents' history folders: read by shape, tool noise left out.
const { importChats, readImports } = await import('../lib/panels/chatImport')
const { parseHistoryFile } = await import('../lib/panels/historyImport')
const spoken = (name: string, content: unknown) =>
  parseHistoryFile(name, typeof content === 'string' ? content : JSON.stringify(content)).map((m) => `${m.role}:${m.text}`)
assert.deepEqual(
  spoken('a.json', {
    sessionId: 'g',
    messages: [
      { type: 'user', content: 'hi' },
      { type: 'gemini', content: [{ type: 'thinking', text: 'no' }, { text: 'yo' }] },
    ],
  }),
  ['user:hi', 'assistant:yo'],
)
assert.deepEqual(
  spoken(
    'b.jsonl',
    '{"role":"user","content":"hi"}\n{broken\n{"type":"assistant","message":{"content":[{"type":"text","text":"yo"},{"type":"tool_use","name":"x"}]}}',
  ),
  ['user:hi', 'assistant:yo'],
)
assert.deepEqual(
  spoken('ui_messages.json', [
    { type: 'say', say: 'text', text: 'task' },
    { type: 'say', say: 'api_req_started', text: '{}' },
    { type: 'say', say: 'text', text: 'done' },
  ]),
  ['user:task', 'assistant:done'],
)
assert.deepEqual(spoken('.aider.chat.history.md', '# aider chat started at 2026-01-01 10:00:00\n#### fix it\n> tokens: 1\nFixed.\n'), [
  'user:fix it',
  'assistant:Fixed.',
])
assert.deepEqual(spoken('package.json', { name: 'x', type: 'module' }), [])
const history = path.join(root, '.otheragent', 'tmp')
execFileSync('mkdir', ['-p', history])
writeFileSync(
  path.join(history, 'logs.json'),
  JSON.stringify([
    { sessionId: 'one', type: 'user', message: 'first' },
    { sessionId: 'two', type: 'user', message: 'second' },
  ]),
)
assert.deepEqual(await importChats(path.dirname(history)), { added: 2, updated: 0, unchanged: 0 })
assert.equal((await readImports())[0].source, 'otheragent')

// Filing friction runs gh once and remembers the link.
const { frictionIssues, frictionPatterns } = await import('../lib/panels/frictionIssues')
const { writeJson } = await import('../lib/panels/jsonFile')
const repo = path.join(root, 'repo')
const shim = path.join(root, 'shim')
execFileSync('mkdir', ['-p', repo, shim])
execFileSync('git', ['init', '-q', repo])
execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', 'https://github.com/o/r.git'])
writeFileSync(path.join(shim, 'gh'), `#!/bin/sh\necho "$@" >> '${root}/gh.log'\necho https://github.com/o/r/issues/7\n`)
chmodSync(path.join(shim, 'gh'), 0o755)
process.env.PATH = `${shim}:${process.env.PATH}`
const hit = {
  ...record('f', 'Fix'),
  cwd: repo,
  modified: 1,
  friction: [{ at: 1, kind: 'correction', text: 'not like that', uuid: 'm' }],
} as unknown as ArchiveRecord
await writeJson(path.join(process.env.BRUMBY_ARCHIVE_DIR!, 'records.json'), { version: ARCHIVE_VERSION, records: { f: hit } })
const [pattern] = frictionPatterns([hit])
const filed = await frictionIssues.act({ panel: 'friction-issues', action: 'file', id: pattern.id })
assert.match(filed, /issues\/7/)
assert.match(await frictionIssues.act({ panel: 'friction-issues', action: 'file', id: pattern.id }), /^Already filed/)
assert.equal(readFileSync(path.join(root, 'gh.log'), 'utf8').match(/issue create/g)?.length, 1)
// Agent databases, with the schemas AgentsView's parsers read.
const { parseDatabase } = await import('../lib/panels/historyImport')
if (process.versions.bun) {
  const { Database } = await (0, eval)('import("bun:sqlite")')
  const { zstdCompressSync } = await import('node:zlib')
  const build = async (name: string, sql: string, rows: [string, unknown[]][] = []) => {
    const file = path.join(root, `${name}.db`)
    const db = new Database(file)
    db.exec(sql)
    for (const [insert, values] of rows) db.query(insert).run(...values)
    db.close()
    return (await parseDatabase(file)).map((m) => `${m.role}:${m.text}`)
  }
  const both = ['user:hi', 'assistant:yo']
  assert.deepEqual(
    await build('crush', 'CREATE TABLE messages (id, session_id, role, parts)', [
      ['INSERT INTO messages VALUES (1,2,?,?)', ['user', '[{"type":"text","data":{"text":"hi"}}]']],
      ['INSERT INTO messages VALUES (2,2,?,?)', ['assistant', '[{"type":"text","data":{"text":"yo"}}]']],
    ]),
    both,
  )
  assert.deepEqual(
    await build('shelley', 'CREATE TABLE messages (conversation_id, type, llm_data)', [
      ['INSERT INTO messages VALUES (1,?,?)', ['user', '{"Role":0,"Content":[{"Type":2,"Text":"hi"}]}']],
      ['INSERT INTO messages VALUES (1,?,?)', ['agent', '{"Role":1,"Content":[{"Type":3,"Thinking":"x"},{"Type":2,"Text":"yo"}]}']],
    ]),
    both,
  )
  assert.deepEqual(
    await build('zed', 'CREATE TABLE threads (id, data_type, data BLOB)', [
      [
        'INSERT INTO threads VALUES (1,?,?)',
        ['zstd', zstdCompressSync(Buffer.from('{"messages":[{"User":{"content":[{"Text":"hi"}]}},{"Agent":{"content":[{"Text":"yo"}]}}]}'))],
      ],
    ]),
    both,
  )
  assert.deepEqual(
    await build('cursor', 'CREATE TABLE cursorDiskKV (key, value BLOB)', [
      ['INSERT INTO cursorDiskKV VALUES (?,?)', ['bubbleId:c:1', '{"bubbleId":"1","type":1,"text":"hi"}']],
      ['INSERT INTO cursorDiskKV VALUES (?,?)', ['bubbleId:c:2', '{"bubbleId":"2","type":2,"text":"yo"}']],
    ]),
    both,
  )
  assert.deepEqual(
    await build('kiro', 'CREATE TABLE conversations_v2 (key, conversation_id, value)', [
      [
        'INSERT INTO conversations_v2 VALUES (1,2,?)',
        ['{"history":[{"user":{"content":{"Prompt":{"prompt":"hi"}}},"assistant":{"Response":{"content":"yo"}}}]}'],
      ],
    ]),
    both,
  )
  // Antigravity steps are protobuf: field 19.3.1 is a prompt, 20.1 a reply.
  const pb = (number: number, value: Buffer | string) => {
    const body = Buffer.from(value)
    return Buffer.concat([
      Buffer.from(number < 16 ? [number * 8 + 2] : [((number * 8 + 2) % 128) + 128, Math.floor((number * 8 + 2) / 128)]),
      Buffer.from([body.length]),
      body,
    ])
  }
  assert.deepEqual(
    await build('antigravity', 'CREATE TABLE steps (idx, step_type, step_payload BLOB)', [
      ['INSERT INTO steps VALUES (0,14,?)', [pb(19, pb(3, pb(1, 'hi')))]],
      ['INSERT INTO steps VALUES (1,15,?)', [pb(20, pb(1, 'yo'))]],
    ]),
    both,
  )
  assert.deepEqual(
    await build('goose', 'CREATE TABLE messages (session_id, role, content_json, created_timestamp)', [
      ['INSERT INTO messages VALUES (1,?,?,1700000000)', ['user', '[{"type":"text","text":"hi"}]']],
      ['INSERT INTO messages VALUES (1,?,?,1700000001)', ['assistant', '[{"type":"thinking","thinking":"x"},{"type":"text","text":"yo"}]']],
    ]),
    both,
  )
  assert.deepEqual(
    await build(
      'piebald',
      'CREATE TABLE messages (id, parent_chat_id, role, created_at); CREATE TABLE message_parts (id, parent_chat_message_id, part_index); CREATE TABLE message_part_text (message_part_id, is_thinking); CREATE TABLE message_content_nodes (id, parent_text_part_id, node_index); CREATE TABLE message_node_text (node_id, content)',
      ['user', 'assistant'].flatMap((role, at): [string, unknown[]][] => [
        ['INSERT INTO messages VALUES (?,1,?,NULL)', [at, role]],
        ['INSERT INTO message_parts VALUES (?,?,0)', [at, at]],
        ['INSERT INTO message_part_text VALUES (?,0)', [at]],
        ['INSERT INTO message_content_nodes VALUES (?,?,0)', [at, at]],
        ['INSERT INTO message_node_text VALUES (?,?)', [at, at ? 'yo' : 'hi']],
      ]),
    ),
    both,
  )
  assert.deepEqual(
    await build('warp', 'CREATE TABLE ai_queries (conversation_id, input, start_ts)', [
      ['INSERT INTO ai_queries VALUES (1,?,?)', ['[{"Query":{"text":"hi"}}]', '2026-01-01 00:00:00']],
    ]),
    ['user:hi'],
  )
  // Another program's WAL database after a clean exit has no side files beside it.
  const { DatabaseSync } = await (0, eval)('import("node:sqlite")')
  const walFile = path.join(root, 'wal.db')
  const wal = new DatabaseSync(walFile)
  wal.exec(
    `PRAGMA journal_mode=WAL; CREATE TABLE ai_queries (conversation_id, input, start_ts); INSERT INTO ai_queries VALUES (1,'[{"Query":{"text":"hi"}}]','2026-01-01 00:00:00')`,
  )
  wal.close()
  assert.ok(!existsSync(`${walFile}-wal`))
  assert.deepEqual(
    (await parseDatabase(walFile)).map((m) => m.text),
    ['hi'],
  )
}

// Imports count in the reports and cannot be opened as live sessions.
const { importedRecords } = await import('../lib/panels/chatImport')
const { refOf } = await import('../lib/archive/reports/shared')
const imported = await importedRecords()
assert.equal(imported.length, 2)
assert.equal(imported[0].prompts, 1)
assert.equal(refOf(imported[0]), undefined)
const { readArchiveReport } = await import('../lib/archive/service')
const report = await readArchiveReport({ report: 'usage', range: 'all' }, { refresh: false })
assert.match(JSON.stringify(report.controls), /otheragent/)

const { postgresRecordsSql } = await import('../lib/archive/replica')
assert.match(postgresRecordsSql([record('a', "it's")], 'box'), /it''s/)

const html =
  '<div class="outer-cell"><div class="x mdl-typography--body-1">Prompted&nbsp;two<br>lines<br>Nov 9, 2026, 9:15:42 PM PST<br><p>a &amp; b</p></div></div>'
assert.deepEqual(spoken('MyActivity.html', `<title>Gemini Apps</title>${html}`), ['user:two\nlines', 'assistant:a & b'])
assert.deepEqual(spoken('e.jsonl', '{"event":{"user":{"text":"hi"}}}\n{"event":{"assistant":{"text":"yo"}}}'), ['user:hi', 'assistant:yo'])
const { sharedChat, postgresTranscriptSql } = await import('../lib/archive/replica')
const chat = sharedChat(record('a', secret), [
  message('1', 'user', `key ${secret}`),
  message('2', 'assistant', [
    { type: 'tool_use', name: 'Bash' },
    { type: 'text', text: 'done' },
  ]),
])
assert.ok(!JSON.stringify(chat).includes(secret))
assert.equal(chat.messages.length, 2)
assert.match(postgresTranscriptSql([chat]), /brumby_transcripts/)

console.log('Archive tools smoke: PASS')
process.exit(0)
