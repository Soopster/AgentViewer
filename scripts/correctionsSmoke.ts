// Correction Memory end to end, hermetic: a temporary store, index rows handed in directly, and a fake model.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { scoreCorrection, CANDIDATE_THRESHOLD } from '../lib/corrections/detect'
import { matchRule, selectRules } from '../lib/corrections/cluster'
import { parseExtraction } from '../lib/corrections/extract'
import { createCorrections, lastExchange } from '../lib/corrections/service'
import { correctionsStore } from '../lib/corrections/store'
import { ruleHealth, type CorrectionCandidate, type CorrectionRule } from '../lib/corrections/types'
import type { IndexedPromptExchange } from '../lib/session-index/corrections'
import type { ModelAsk } from '../lib/plugins/modelService'
import type { SessionMessage } from '../lib/types'
import { manifest } from '../plugins/corrections/manifest'
import { findPluginBlockRegions, patternBlockParser, registerBlockParser } from '../lib/blockRegistry'

const signal = new AbortController().signal
const pass = (name: string) => console.log(`ok  ${name}`)

// ── detection ─────────────────────────────────────────────────────────────────────────────────────────────────
const corrects = (text: string, extra: { interrupted?: boolean } = {}) => scoreCorrection(text, { followsReply: true, ...extra }).score >= CANDIDATE_THRESHOLD
for (const text of [
  'No, use the existing helper in lib/',
  "Don't mock the database in these tests",
  'Why did you delete the lockfile?',
  'I said not to touch package.json',
  'can no longer turn off borders',
  "Windows doesn't look good",
  'Stop adding comments to every line',
  'You forgot to update the TUI too',
])
  assert(corrects(text), `pushback is a candidate: ${text}`)
assert(corrects('use pnpm here', { interrupted: true }), 'an interrupt makes a plain redirect a candidate')
for (const text of [
  'Continue',
  'Commit and push',
  'No worries, take your time',
  "Don't forget to also add the web view",
  'Add a dark theme to the settings page',
  'yes',
  '/model sonnet',
  'Implement the plan.',
])
  assert(!corrects(text), `not a correction: ${text}`)
assert(!corrects('Here is the regex: `no, wrong` [Image #2]'), 'code and image references are not read')
assert.equal(scoreCorrection('No, use the existing helper', { followsReply: false }).score, 0, 'a first prompt corrects nothing')
pass('detection')

// ── the live exchange ─────────────────────────────────────────────────────────────────────────────────────────
const msg = (type: 'user' | 'assistant', text: string, uuid: string): SessionMessage =>
  ({
    type,
    uuid,
    session_id: 's',
    parent_tool_use_id: null,
    timestamp: new Date(1_700_000_000_000).toISOString(),
    message: { role: type, content: [{ type: 'text', text }] },
  }) as unknown as SessionMessage
const exchange = lastExchange([
  msg('user', 'Add tests', 'u1'),
  msg('assistant', 'I mocked the database.', 'a1'),
  msg('user', '[Request interrupted by user]', 'u2'),
  msg('user', 'No, hit the real database', 'u3'),
])
assert.equal(exchange?.prompt.uuid, 'u3')
assert.equal(exchange?.prior, 'I mocked the database.')
assert.equal(exchange?.interrupted, true)
pass('last exchange (prompt, prior reply, interrupt)')

// ── extraction parsing ────────────────────────────────────────────────────────────────────────────────────────
const fakeCandidate = (id: string): CorrectionCandidate => ({
  id,
  sessionKey: 'k',
  provider: 'claude',
  sessionId: 's',
  uuid: id,
  repo: '/repo',
  prompt: 'p',
  prior: '',
  interrupted: false,
  score: 3,
  signals: [],
  ts: 1,
})
const parsed = parseExtraction(
  'Here: {"results":[{"id":"a","isCorrection":true,"rule":"Never mock the database in integration tests","keywords":["tests","mock"],"scope":"repo"},{"id":"zz","isCorrection":true,"rule":"stray id"},{"id":"b","isCorrection":true,"rule":"short"},{"id":"a","isCorrection":false,"rule":"duplicate"}]}',
  [fakeCandidate('a'), fakeCandidate('b')],
)
assert.equal(parsed.length, 2, 'unknown and repeated ids are dropped')
assert.equal(parsed[0]!.isCorrection, true)
assert.deepEqual(parsed[0]!.appliesWhen.keywords, ['tests', 'mock'])
assert.equal(parsed[1]!.isCorrection, false, 'a rule too short to mean anything is not a correction')
assert.deepEqual(parseExtraction('not json', [fakeCandidate('a')]), [])
pass('extraction parsing')

// ── clustering ────────────────────────────────────────────────────────────────────────────────────────────────
const baseRule = (text: string, extra: Partial<CorrectionRule> = {}): CorrectionRule => ({
  id: text,
  version: 1,
  text,
  appliesWhen: { keywords: [], paths: [], tools: [] },
  scope: 'repo',
  repo: '/repo',
  status: 'active',
  author: 'learned',
  evidence: [],
  createdAt: 0,
  updatedAt: 0,
  injections: 0,
  recurrences: { injected: 0, notInjected: 0 },
  ...extra,
})
const mockRule = baseRule('Never mock the database in integration tests', { appliesWhen: { keywords: ['mock', 'database'], paths: [], tools: [] } })
const helperRule = baseRule('Reuse existing helpers in lib before writing new ones')
assert.equal(
  matchRule([mockRule, helperRule], { text: 'Do not mock the database in tests', appliesWhen: { keywords: ['database'], paths: [], tools: [] }, repo: '/repo' })
    ?.id,
  mockRule.id,
  'two phrasings merge',
)
assert.equal(
  matchRule([mockRule, helperRule], {
    text: 'Keep commit messages under 72 characters',
    appliesWhen: { keywords: ['commit'], paths: [], tools: [] },
    repo: '/repo',
  }),
  null,
  'unrelated corrections stay apart',
)
assert.equal(
  matchRule([mockRule], { text: 'Never mock the database in integration tests', appliesWhen: { keywords: [], paths: [], tools: [] }, repo: '/elsewhere' }),
  null,
  "another repository's rule is not matched",
)
const picked = selectRules([mockRule, helperRule], { repo: '/repo', message: 'write integration tests for the database layer', first: false, seen: new Set() })
assert.deepEqual(
  picked.rules.map((rule) => rule.id),
  [mockRule.id],
  'only relevant rules on a later turn',
)
assert.equal(
  selectRules([mockRule, helperRule], { repo: '/repo', message: 'hello', first: true, seen: new Set() }).rules.length,
  2,
  'standing rules on a first turn',
)
assert.equal(
  selectRules([{ ...mockRule, status: 'muted' }], { repo: '/repo', message: 'mock the database', first: true, seen: new Set() }).rules.length,
  0,
  'a muted rule is never shown',
)
pass('clustering and selection')

// ── the service ───────────────────────────────────────────────────────────────────────────────────────────────
const dir = await mkdtemp(path.join(tmpdir(), 'corrections-smoke-'))
try {
  let rows: IndexedPromptExchange[] = []
  let nextRow = 0
  const row = (sessionKey: string, uuid: string, prompt: string, ts: number, prior = 'I added a mock for the database client.'): IndexedPromptExchange => ({
    rowId: ++nextRow,
    sessionKey,
    provider: sessionKey.split(':')[0]!,
    sessionId: sessionKey.split(':')[1]!,
    uuid,
    cwd: '/repo',
    prompt,
    timestampMs: ts,
    prior,
    priorAt: ts - 10,
    previousPrompt: 'Write tests',
    previousPromptAt: ts - 100,
  })
  let calls = 0
  const ask: ModelAsk = async ({ prompt }) => {
    calls++
    const ids = [...prompt.matchAll(/### id: (\S+)/g)].map((match) => match[1])
    const texts = prompt.split('### id: ').slice(1)
    return JSON.stringify({
      results: ids.map((id, index) =>
        /mock/i.test(texts[index] ?? '')
          ? {
              id,
              isCorrection: true,
              rule: 'Never mock the database in tests; use the real test database',
              keywords: ['mock', 'database', 'tests'],
              scope: 'repo',
            }
          : { id, isCorrection: false, rule: '' },
      ),
    })
  }
  let clock = 1_000_000
  const corrections = createCorrections({
    store: correctionsStore(() => dir),
    ask,
    readExchanges: async (after) => rows.filter((item) => item.rowId > after),
    repoRoot: async () => '/repo',
    enabled: () => true,
    now: () => clock,
    promote: async () => '/repo/CLAUDE.md',
  })
  const target = (sessionId: string) => ({ provider: 'claude' as const, sessionId })
  const turn = (sessionId: string, message: string) => corrections.recall({ target: target(sessionId), signal, body: { cwd: '/repo', message } })

  rows = [
    row('claude:s1', 'p1', "No, don't mock the database", 100),
    row('claude:s1', 'p2', 'Commit and push', 200),
    row('codex:s2', 'p3', 'Make the button blue', 300),
  ]
  let snapshot = await corrections.service.read('/repo')
  assert.equal(snapshot.pending, 1, 'only the pushback is queued')
  assert.equal(calls, 0, 'reading never calls a model')
  snapshot = await corrections.service.mine('/repo')
  assert.equal(snapshot.rules.length, 1)
  assert.equal(snapshot.rules[0]!.status, 'proposed', 'one session is not enough to activate a learned rule')
  assert.equal(await turn('fresh', 'add tests for the database mock'), null, 'a proposed rule is not shown')
  // Indexed after later rows, with an older timestamp: a session synced late is still scanned.
  rows.push(row('claude:s1', 'p1b', 'Stop mocking the database, I said', 150))
  snapshot = await corrections.service.mine('/repo')
  assert.equal(snapshot.rules[0]!.evidence.length, 2)
  assert.equal(snapshot.rules[0]!.status, 'proposed', 'saying it twice in one session does not activate it')

  rows.push(row('codex:s3', 'p4', 'Why did you mock the database again?', 400))
  snapshot = await corrections.service.mine('/repo')
  assert.equal(snapshot.rules.length, 1, 'the second session restates the same rule')
  assert.equal(snapshot.rules[0]!.status, 'active', 'two sessions activate it')
  assert.equal(snapshot.rules[0]!.evidence.length, 3)
  const activatedAt = snapshot.rules[0]!.activatedAt!
  pass('mining: queue, extract, cluster, two-session activation')

  const injected = await turn('s4', 'write tests for the database layer')
  assert(injected?.includes('<brumby_corrections>') && injected.includes('Never mock the database'), 'an active rule is shown')
  assert.equal(await turn('s4', 'more tests for the database please'), null, 'a session is shown a rule once')
  assert.equal(await turn('s4', injected!), null, 'a message already carrying the block is left alone')
  assert.equal((await corrections.store.read()).rules[0]!.injections, 1)
  pass('injection and per-session dedupe')

  clock = activatedAt + 1000
  rows.push(
    row('claude:s4', 'p5', 'No! You mocked the database again', activatedAt + 500),
    row('claude:s5', 'p6', 'Stop mocking the database', activatedAt + 600),
  )
  snapshot = await corrections.service.mine('/repo')
  let rule = snapshot.rules[0]!
  assert.deepEqual(rule.recurrences, { injected: 1, notInjected: 1 }, 'recurrence is attributed by whether that session was shown the rule')
  rows.push(row('claude:s4', 'p7', 'You mocked the database AGAIN, stop', activatedAt + 700))
  snapshot = await corrections.service.mine('/repo')
  rule = snapshot.rules[0]!
  assert.equal(ruleHealth(rule, clock), 'not-working', 'recurring after being shown twice flags the rule')
  pass('recurrence measurement')

  snapshot = await corrections.service.mutate('/repo', { type: 'mute', id: rule.id, expectedVersion: rule.version, muted: true })
  assert.equal(await turn('s9', 'database tests'), null, 'muted is never shown')
  rule = snapshot.rules[0]!
  await assert.rejects(
    corrections.service.mutate('/repo', { type: 'accept', id: rule.id, expectedVersion: rule.version - 1 }),
    /changed/,
    'a stale version is refused',
  )
  snapshot = await corrections.service.mutate('/repo', {
    type: 'edit',
    id: rule.id,
    expectedVersion: rule.version,
    text: 'Use the real test database, never mocks',
  })
  assert.equal(snapshot.rules[0]!.author, 'person')
  rule = snapshot.rules[0]!
  snapshot = await corrections.service.mutate('/repo', { type: 'promote', id: rule.id, expectedVersion: rule.version })
  assert.equal(snapshot.rules[0]!.status, 'promoted')
  assert.equal(snapshot.rules[0]!.promotedTo, '/repo/CLAUDE.md')
  pass('mutations: mute, version check, edit, promote')

  // A live afterTurn hook and the index scan see the same prompt: one candidate.
  const liveRows = [msg('assistant', 'Done, I rewrote the helper.', 'a9'), msg('user', 'Why did you rewrite it? Use the existing helper', 'p8')]
  await corrections.noteTurn({ target: { provider: 'claude', sessionId: 's8' }, signal, followUps: 0, readMessages: async () => liveRows })
  rows.push(row('claude:s8', 'p8', 'Why did you rewrite it? Use the existing helper', activatedAt + 800, 'Done, I rewrote the helper.'))
  await corrections.scan()
  assert.equal((await corrections.store.read()).pending.length, 1, 'live hook and index agree on one candidate')
  pass('live detection de-duplicates with the index')

  // Two processes writing the store at once: neither change is lost.
  const child = spawn(
    process.execPath,
    [
      '-e',
      `
    const { correctionsStore } = await import(${JSON.stringify(path.resolve('lib/corrections/store.ts'))});
    const store = correctionsStore(() => ${JSON.stringify(dir)});
    for (let i = 0; i < 40; i++) await store.update(state => { state.examined.push('child-' + i); return true });
  `,
    ],
    { stdio: 'inherit' },
  )
  // Listen at spawn: a child that finishes before the parent's writes would otherwise emit `exit` to no one.
  const childDone = new Promise<void>((resolve, reject) => child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`child exited ${code}`)))))
  for (let i = 0; i < 40; i++)
    await corrections.store.update((state) => {
      state.examined.push(`parent-${i}`)
      return true
    })
  await childDone
  const examined = (await corrections.store.read()).examined
  assert.equal(examined.filter((id) => id.startsWith('child-')).length, 40)
  assert.equal(examined.filter((id) => id.startsWith('parent-')).length, 40)
  pass('concurrent writers keep every change')

  for (const spec of manifest.blocks) {
    const parser = patternBlockParser(`corrections.${spec.kind}`, spec, 'corrections')
    assert(parser, `${spec.kind} pattern is accepted`)
    registerBlockParser(parser)
  }
  assert.equal(findPluginBlockRegions(injected!).find((region) => region.kind === 'corrections.learned')?.card.title, 'Learned corrections shown')
  pass('injected block renders as a card')
} finally {
  await rm(dir, { recursive: true, force: true })
}
console.log('corrections smoke passed')
