// Labels and parents, period exports, Cursor and xAI usage, SSH and S3 sync,
// against stand-ins for the API, `ssh` and `aws`.
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'

const root = mkdtempSync(path.join(tmpdir(), 'extras-'))
process.env.BRUMBY_ARCHIVE_DIR = path.join(root, 'archive')
const { labelSession, setParent, readAnnotations } = await import('../lib/sessionAnnotations.mjs')
const { importCursorUsage, importXaiCsv, importedUsageRecords } = await import('../lib/panels/usageImport')
const { periodDocuments } = await import('../lib/archive/periodExport')
const sync = await import('../lib/panels/archiveSync')

labelSession('a', ['ticket=1', 'nightly'])
labelSession('a', ['ticket=2'])
assert.deepEqual(readAnnotations().a.labels, ['nightly', 'ticket=2'])
labelSession('a', [], { remove: ['nightly'] })
setParent('b', 'a')
assert.throws(() => setParent('a', 'b'), /descends/)
assert.throws(() => setParent('a', 'a'), /own parent/)
assert.deepEqual(readAnnotations(), { a: { labels: ['ticket=2'], parent: null }, b: { labels: [], parent: 'a' } })

const csv = path.join(root, 'xai.csv')
writeFileSync(
  csv,
  'Billing Item ID,Event Time,Product,Charge Category,Usage Type,Principal ID,Usage,Pricing Currency,Pricing Contracted,Model,User Email\n' +
    'i1,2026-01-02T03:10:00Z,grok-build,Usage,Text,p,"{""prompt-text-tokens"":""100"",""completion-text-tokens"":""20""}",USD,0.5,grok-4,x@example.com\n',
)
assert.deepEqual(await importXaiCsv(csv), { added: 1, total: 1 })
assert.deepEqual(await importXaiCsv(csv), { added: 0, total: 1 })

let calls = 0
const api = createServer((request, response) => {
  calls += 1
  assert.equal(request.headers.authorization, `Basic ${Buffer.from('key:').toString('base64')}`)
  if (calls === 1) {
    response.writeHead(429, { 'retry-after': '1' })
    response.end()
    return
  }
  response.setHeader('content-type', 'application/json')
  response.end(
    JSON.stringify({
      usageEvents: [
        {
          conversationId: 'c1',
          timestamp: String(Date.parse('2026-01-02T03:20:00Z')),
          model: 'm',
          chargedCents: 25,
          tokenUsage: { inputTokens: 7, outputTokens: 3 },
        },
      ],
    }),
  )
})
await new Promise<void>((resolve) => api.listen(0, resolve))
assert.deepEqual(await importCursorUsage({ key: 'key', base: `http://127.0.0.1:${(api.address() as AddressInfo).port}`, wait: 1 }), { added: 1, total: 1 })
api.close()

const records = await importedUsageRecords()
assert.equal(records.length, 2)
const hour = periodDocuments(records, 'hour', ['2026-01-02-03']) as {
  totals: { inputTokens: number; costUsd: number; sessions: number }
  digest: string
  byAgent: { name: string }[]
}
assert.deepEqual([hour.totals.inputTokens, hour.totals.costUsd, hour.totals.sessions], [107, 0.75, 2])
assert.deepEqual(
  hour.byAgent.map((entry) => entry.name),
  ['cursor', 'grok'],
)
assert.match(hour.digest, /^sha256:[0-9a-f]{64}$/)
assert.equal((periodDocuments(records, 'day', ['2026-01-02']) as unknown[]).length, 24)
assert.equal((periodDocuments(records, 'digest', ['2026-01-01', '2026-01-02']) as unknown[]).length, 48)
assert.throws(() => periodDocuments(records, 'hour', ['2999-01-01-00']), /not ended/)

// Stand-ins on PATH: ssh prints a dump, aws copies into a directory playing the bucket.
const bin = path.join(root, 'bin')
const bucket = path.join(root, 'bucket-store')
mkdirSync(bin)
mkdirSync(bucket)
const dump = { ...(await sync.dumpRecords()), records: [{ ...records[0], key: 'remote:1' }] }
writeFileSync(path.join(root, 'dump.json'), JSON.stringify(dump))
writeFileSync(path.join(bin, 'ssh'), `#!/bin/sh\n[ "$1 $2 $3 $4 $5" = "-- me@box brumby sync dump" ] && cat "${root}/dump.json"\n`)
writeFileSync(
  path.join(bin, 'aws'),
  `#!/bin/sh\nif [ "$2" = cp ]; then cp "$3" "${bucket}/$(basename "$4")"; else cp "${bucket}"/*.json "$4"/ 2>/dev/null; true; fi\n`,
)
chmodSync(path.join(bin, 'ssh'), 0o755)
chmodSync(path.join(bin, 'aws'), 0o755)
process.env.PATH = `${bin}:${process.env.PATH}`
assert.equal(await sync.pullMachine('me@box'), 1)
await assert.rejects(sync.pullMachine('-oProxyCommand=x'), /host/)
writeFileSync(path.join(bucket, 'brumby-other.json'), JSON.stringify({ ...dump, machine: 'other', records: [{ ...records[1], key: 'bucket:1' }] }))
await sync.configureSync('s3://team/archive/')
await sync.publishRecords()
assert.deepEqual((await sync.readOtherMachines()).map((machine) => machine.machine).sort(), ['me@box', 'other'])
assert.deepEqual((await sync.withOtherMachines([])).map((record) => record.key).sort(), ['bucket:1', 'remote:1'])
// Raw entries come from the SDK's import, redacted unless asked, and go only over https.
const { readRawSession, uploadRawSession } = await import('../lib/archive/rawSession')
const load = async (_id: string, store: { append: (key: { projectKey: string; sessionId: string; subpath?: string }, entries: never[]) => Promise<void> }) => {
  await store.append({ projectKey: 'p', sessionId: 's' }, [{ type: 'user', text: `key AKIA${'QZ7M2KD9XWPT4LRB'}` }] as never[])
  await store.append({ projectKey: 'p', sessionId: 's', subpath: 'subagents/a' }, [{ type: 'user' }] as never[])
}
const raw = await readRawSession('s', { load: load as never })
assert.deepEqual(
  raw.files.map((file) => file.subpath),
  [null, 'subagents/a'],
)
assert.equal(raw.redacted, 1)
assert.ok(!JSON.stringify(raw).includes('QZ7M2KD9XWPT4LRB'))
assert.ok(JSON.stringify(await readRawSession('s', { load: load as never, reveal: true })).includes('QZ7M2KD9XWPT4LRB'))
await assert.rejects(uploadRawSession(raw, 'http://example.com/x'), /https/)
let received = ''
const sink = createServer((request, response) => {
  request.on('data', (chunk) => {
    received += chunk
  })
  request.on('end', () => response.end())
})
await new Promise<void>((resolve) => sink.listen(0, resolve))
await uploadRawSession(raw, `http://127.0.0.1:${(sink.address() as AddressInfo).port}/raw`, 't')
sink.close()
assert.equal(JSON.parse(received).sessionId, 's')
// The session list filters.
const { matchesFilter, sessionStatus } = await import('../lib/panels/sessionFilter')
const now = 10_000_000_000
const row = {
  title: 'Fix login',
  sessionId: 's1',
  provider: 'claude',
  cwd: '/r/shop',
  prompts: 3,
  endedAt: now - 2 * 3_600_000,
  modified: 0,
  health: { archetype: 'standard' },
  vitals: { orphan: true },
} as never
const extra = { now, labels: () => ['ticket=ABC'], pr: () => 'https://github.com/o/r/pull/12' }
assert.equal(sessionStatus(row, now), 'unclean')
assert.ok(matchesFilter(row, 'agent:claude project:shop min:3 status:unclean label:ticket=ABC pr:o/r#12 -single -automated login', extra))
for (const miss of ['min:4', 'status:stale', 'pr:o/r#1', 'agent:codex', 'absent']) assert.equal(matchesFilter(row, miss, extra), false, miss)
// Titles and labels are translated; names and cells are not.
const { translateReport, translate, LANGUAGES: languages } = await import('../lib/i18n/languages')
const { readLanguage, setLanguage } = await import('../lib/i18n/setting')
for (const [id] of languages) if (id !== 'en') assert.notEqual(translate('Every day', id), 'Every day', id)
const spoken = translateReport(
  {
    title: 'Activity',
    views: [],
    controls: [
      {
        id: 'project',
        label: 'Project',
        value: '',
        options: [
          { id: '', label: 'All' },
          { id: '/r/Files', label: 'Files' },
        ],
      },
    ],
    blocks: [{ kind: 'table', title: 'Every day', columns: [{ label: 'Model' }], rows: [{ cells: ['Model'] }] }],
  } as never,
  'fr',
)
assert.equal(spoken.controls[0].options[1].label, 'Files')
assert.notEqual(spoken.controls[0].options[0].label, 'All')
assert.deepEqual((spoken.blocks[0] as { rows: { cells: string[] }[] }).rows[0].cells, ['Model'])
assert.notEqual((spoken.blocks[0] as { title: string }).title, 'Every day')
await setLanguage('ja')
assert.equal(await readLanguage(), 'ja')
await assert.rejects(setLanguage('xx'))
await setLanguage('en')
console.log('archiveExtrasSmoke ok')
