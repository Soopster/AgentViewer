// The phone app's network code (mobile/src/api), run under Bun against a small server that behaves like the real one.
import { same } from '../mobile/src/api/same'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { alertId, newAlerts, readAlertId } from '../mobile/src/api/alerts'
import { arrange, chosenView, lookOf, PHONE_VIEW, readViews, spent, viewChoices } from '../mobile/src/api/look'
import { askForRuns, knownRuns } from '../mobile/src/api/codeColors'
import { codeInk, inkedRuns } from '../mobile/src/ui/codeInk'
import { CODE_KINDS, MAX_CODE_BLOCKS, MAX_CODE_CHARS } from '../lib/codeRuns'
import { editsOf, LINE, markedLines, patchLines, pieces, replacedLines } from '../mobile/src/api/diff'
import { marked, RUN, tableAt } from '../mobile/src/api/markdown'
import { DEFAULT_SETTINGS, readSettings } from '../mobile/src/api/settings'
import { BUILTIN_VIEW_SPECS } from '../tui/viewSpec'
import { contrastRatio, parseHexColor } from '../lib/themeReadability'
import { dark, light, unpackTheme, type Theme } from '../mobile/src/ui/brumby'
import { PLUGIN_MANIFESTS } from '../lib/plugins/catalog'
import { THEME_PACKS } from '../mobile/src/ui/palettes'
import { PALETTES_FILE, palettesSource } from './mobileThemes'
import { createClient, ApiError, type Fetch } from '../mobile/src/api/client'
import { keepStream, type Connection } from '../mobile/src/api/liveStream'
import { pair, parsePairingLink } from '../mobile/src/api/pairing'
import { buildRows, splitCode } from '../mobile/src/api/rows'
import { sendTurn, steerTurn } from '../mobile/src/api/session'
import { createSseParser, type SseFrame } from '../mobile/src/api/sse'
import { mergeWindow, prependPage } from '../mobile/src/api/transcript'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Session, SessionMessage } from '../lib/types'

declare const Bun: {
  serve(options: { port: number; idleTimeout: number; fetch(request: Request): Promise<Response> }): { port: number; stop(force: boolean): Promise<void> }
}
const fetcher = fetch as unknown as Fetch
const until = async (check: () => boolean, what: string) => {
  for (let at = 0; at < 100; at++) {
    if (check()) return
    await sleep(50)
  }
  assert.fail(`Timed out waiting for ${what}`)
}

// Pairing links
const token = 'a+b/c='
const page = `https://mac.tail.ts.net/pair#token=${encodeURIComponent(token)}`
assert.deepEqual(parsePairingLink(` ${page}\n`), { origin: 'https://mac.tail.ts.net', token })
assert.deepEqual(parsePairingLink(`brumby://pair?url=${encodeURIComponent(page)}`), { origin: 'https://mac.tail.ts.net', token })
for (const bad of [
  '',
  'https://mac/other#token=x',
  'http://192.168.1.4:3000/pair#token=x',
  'https://trusted.example@evil.example/pair#token=x',
  'brumby://pair?url=%E0%A4%A',
  'javascript:alert(1)',
]) {
  assert.throws(() => parsePairingLink(bad), Error, bad)
}

// Frames split anywhere, CRLF included, come out whole
const wire = 'event: a\r\ndata: {"x":"é"}\r\n\r\n: comment\n\nevent: b\ndata: [DONE]\n\n'
for (let size = 1; size < wire.length; size++) {
  const frames: SseFrame[] = []
  const parse = createSseParser((frame) => frames.push(frame))
  for (let at = 0; at < wire.length; at += size) parse(wire.slice(at, at + size))
  assert.deepEqual(
    frames,
    [
      { event: 'a', data: { x: 'é' } },
      { event: 'b', data: '[DONE]' },
    ],
    `pieces of ${size}`,
  )
}

// Transcript windows
const say = (uuid: string, text = uuid, type: 'user' | 'assistant' = 'assistant') =>
  ({ type, uuid, session_id: 's', parent_tool_use_id: null, message: { role: type, content: [{ type: 'text', text }] } }) as SessionMessage
const held = mergeWindow(null, { offset: 10, total: 13, messages: [say('k'), say('l'), say('m')] })!
const grown = mergeWindow(held, { offset: 12, total: 14, messages: [say('m', 'more'), say('n')] })!
assert.deepEqual(
  grown.messages.map((message) => message.uuid),
  ['k', 'l', 'm', 'n'],
)
assert.equal(grown.offset, 10)
assert.equal(mergeWindow(held, { offset: 20, total: 21, messages: [say('z')] }), null, 'a gap is not papered over')
assert.equal(mergeWindow(held, { offset: 11, total: 13, messages: [say('other'), say('m')] }, true), null, 'a rewritten transcript is read again')
assert.equal(mergeWindow(held, { offset: 0, total: 1, messages: [say('new')], replace: true })!.messages.length, 1)
assert.equal(mergeWindow(held, { offset: 10, total: 13, messages: [say('k', 'edited')] })!.messages.length, 3, 'a short window keeps the rows after it')
assert.equal(prependPage(held, { offset: 8, total: 13, messages: [say('i'), say('j')] })!.offset, 8)
assert.equal(prependPage(held, { offset: 7, total: 13, messages: [say('i')] }), null)

// Rows
assert.deepEqual(
  splitCode('a\n```ts\nconst x = 1\n```\nb').map((part) => [part.code, part.text, part.language]),
  [
    [false, 'a', ''],
    [true, 'const x = 1', 'ts'],
    [false, 'b', ''],
  ],
)
const tool = (type: 'assistant' | 'user', content: unknown) =>
  ({ ...say(type), uuid: `${type}-tool`, type, message: { role: type, content } }) as SessionMessage
const rows = buildRows([
  say('u1', 'Fix it', 'user'),
  say('a1', 'On **it**'),
  tool('assistant', [
    { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls  -la' } },
    { type: 'tool_use', id: 't2', name: 'Read', input: { file_path: '/a' } },
  ]),
  tool('user', [{ type: 'tool_result', tool_use_id: 't1', content: 'no such file', is_error: true }]),
])
assert.deepEqual(
  buildRows([say('u', 'Fix it\n\n<brumby_project_memory>\nsecret\n</brumby_project_memory>', 'user')]).map((row) => row.kind === 'user' && row.text),
  ['Fix it'],
  'added context is not shown as typed',
)
assert.deepEqual(
  rows.map((row) => row.kind),
  ['user', 'text', 'tool', 'tool'],
)
assert.deepEqual(
  rows.slice(2).map((row) => row.kind === 'tool' && [row.summary, row.state]),
  [
    ['ls -la', 'failed'],
    ['/a', 'running'],
  ],
)
assert.equal(new Set(rows.map((row) => row.key)).size, rows.length, 'a native list refuses duplicate keys')

// Views
const saved = readViews({
  views: [{ id: 'view-1', name: 'My Default', base: 'scrollback', overrides: { messageLayout: 'continuous', turnBoundaries: 'rules', fromTheFuture: 1 } }],
  builtins: { codex: { promptMarker: '$' } },
})
const choices = viewChoices('mac', saved)
assert.deepEqual(
  choices.slice(0, 2).map((choice) => [choice.id, choice.label, choice.yours]),
  [
    [PHONE_VIEW, 'Phone', false],
    ['mac:view-1', 'My Default', true],
  ],
)
assert.ok(['claude-code', 'codex', 'stream'].every((id) => choices.some((choice) => choice.id === id)))
assert.equal(new Set(choices.map((choice) => choice.id)).size, choices.length)
assert.equal(choices.filter((choice) => choice.id === PHONE_VIEW).length, 1, "the computers' Phone view is not listed beside the app's own")
assert.equal(chosenView(choices, 'other-mac:view-1').id, PHONE_VIEW, 'a view of another computer is not mistaken for this one')
assert.deepEqual([chosenView(choices, 'mac:view-1').look.promptMarker, chosenView(choices, 'mac:view-1').look.turns], ['', 'rule'])
assert.equal(chosenView(choices, 'codex').look.promptMarker, '$', 'edits to a built-in are kept')
assert.deepEqual(readViews('nonsense'), { views: [], builtins: {} })
const at = (row: (typeof rows)[number], seconds: number) => ({ ...row, at: seconds * 1000 })
const timed = [at(rows[0]!, 0), at(rows[1]!, 5), at(rows[2]!, 6), at(rows[3]!, 72), at({ ...rows[0]!, key: 'u2' }, 100)]
const claude = arrange(timed, lookOf(BUILTIN_VIEW_SPECS['claude-code']), new Set(), false)
assert.deepEqual(
  claude.map((drawn) => (drawn.type === 'row' ? drawn.row.kind : drawn.text)),
  ['user', 'text', 'Ran a command, read a file', 'Worked for 1m 12s', 'user'],
)
const calls = claude.find((drawn) => drawn.type === 'calls')!
assert.equal(arrange(timed, lookOf(BUILTIN_VIEW_SPECS['claude-code']), new Set([calls.key]), false).length, claude.length + 2, 'a run of calls unfolds')
assert.deepEqual(arrange(timed, lookOf(BUILTIN_VIEW_SPECS.continue), new Set(), false).filter((drawn) => drawn.type === 'row').length, 3, 'prose only')
assert.ok(arrange(timed, lookOf(BUILTIN_VIEW_SPECS.full), new Set(), false).every((drawn) => drawn.type !== 'row' || drawn.row.kind !== 'tool' || drawn.open))
for (const choice of choices) {
  const keys = arrange(timed, choice.look, new Set(), true).map((drawn) => drawn.key)
  assert.equal(new Set(keys).size, keys.length, choice.id)
}
assert.equal(spent(3_720_000), '1h 2m')

// Settings, alerts, themes
assert.deepEqual(readSettings(undefined), DEFAULT_SETTINGS)
assert.deepEqual(readSettings('{'), DEFAULT_SETTINGS)
assert.deepEqual(readSettings('{"scheme":"purple","keepAwake":true,"hiddenAgents":[1],"view":"codex"}'), {
  ...DEFAULT_SETTINGS,
  keepAwake: true,
  view: 'codex',
})
const before = new Map([
  ['a', []],
  ['b', [{ id: '1' }]],
])
const now = new Map([['b', [{ id: '1' }, { id: '2' }]]])
assert.deepEqual(newAlerts(null, now, 'all'), [], 'what was already waiting is not news')
assert.deepEqual(newAlerts(before, now, 'needs'), [{ key: 'b', kind: 'needs' }])
assert.deepEqual(newAlerts(before, now, 'all'), [
  { key: 'b', kind: 'needs' },
  { key: 'a', kind: 'finished' },
])
assert.deepEqual(readAlertId(alertId('mac', 'claude:1')), { machine: 'mac', key: 'claude:1' })
assert.equal(readAlertId('x'), null)
assert.equal(readFileSync(PALETTES_FILE, 'utf8'), palettesSource(), 'run: bun run mobile:themes')

// Contrast: 4.5:1 for text, 3:1 for shapes (WCAG AA, as Apple's Accessibility Inspector checks)
const contrast = (a: string, b: string) => contrastRatio(parseHexColor(a)!, parseHexColor(b)!)
const packed = THEME_PACKS.flatMap((pack) => pack.themes)
const shipped = PLUGIN_MANIFESTS.flatMap((manifest) => ('themes' in manifest ? manifest.themes.map((theme: { id: string }) => theme.id) : []))
assert.deepEqual(packed.map(([id]) => id).sort(), shipped.sort(), 'the phone offers every theme once')
const palettes: Array<[string, Theme]> = [
  ['Brumby light', light],
  ['Brumby dark', dark],
  ...packed.map(([id, , scheme, colors]): [string, Theme] => [id, unpackTheme(scheme, colors)]),
]
for (const [name, theme] of palettes) {
  for (const ground of ['screen', 'card', 'raised'] as const) {
    for (const ink of ['text', 'muted', 'accent', 'good', 'warn', 'bad'] as const)
      assert.ok(contrast(theme[ink], theme[ground]) >= 4.5, `${name}: ${ink} on ${ground} is ${contrast(theme[ink], theme[ground]).toFixed(2)}`)
    assert.ok(contrast(theme.faint, theme[ground]) >= 3, `${name}: faint on ${ground} is ${contrast(theme.faint, theme[ground]).toFixed(2)}`)
  }
  for (const [kind, ink] of Object.entries(codeInk(theme)))
    assert.ok(contrast(ink, theme.card) >= 4.5, `${name}: ${kind} in code is ${contrast(ink, theme.card).toFixed(2)}`)
  assert.ok(contrast(theme.text, theme.user) >= 4.5 && contrast(theme.onPrimary, theme.primary) >= 4.5, name)
}

// Code colours: the computer's own route answers, blocks are asked for together, and an older computer once
{
  const { POST } = await import('../app/api/highlight/route')
  const requests: Array<{ blocks: Array<{ language: string; text: string }> }> = []
  const post = (body: unknown) => POST(new Request('http://x/api/highlight', { method: 'POST', body: JSON.stringify(body) }) as never)
  let fails: number | null = null
  const client = () =>
    createClient(
      { origin: 'http://x', credential: '' } as never,
      (async (_url: string, init: { body: string }) => {
        requests.push(JSON.parse(init.body))
        return fails ? new Response('{}', { status: fails }) : post(JSON.parse(init.body))
      }) as unknown as Fetch,
    )
  const mac = client()
  const wanted = async (from: typeof mac, language: string, text: string) =>
    new Promise<void>((done) => {
      askForRuns(from, language, text, done)
    })
  const source = 'const café = "😀" // why\r\nconst n = 1'
  await Promise.all([wanted(mac, 'ts', source), wanted(mac, 'ts', source), wanted(mac, 'pyi', 'x = 1'), wanted(mac, 'nonsense', 'x')])
  assert.equal(requests.length, 1, 'one request for a screen of code')
  assert.equal(requests[0]!.blocks.length, 3)
  const { runs, settled } = knownRuns(mac, 'ts', source)
  assert.ok(settled && runs)
  const pieces = Array.from({ length: runs.length / 3 }, (_, at) => [source.slice(runs[at * 3], runs[at * 3 + 1]).trim(), CODE_KINDS[runs[at * 3 + 2]!]])
  assert.deepEqual(pieces, [
    ['const', 'keyword'],
    ['"😀"', 'string'],
    ['// why', 'comment'],
    ['const', 'keyword'],
    ['1', 'number'],
  ])
  assert.equal(inkedRuns(runs, dark)[2], parseInt(`${dark.accent.slice(1)}ff`, 16))
  assert.ok(knownRuns(mac, 'pyi', 'x = 1').runs, 'every spelling of a language')
  assert.deepEqual(knownRuns(mac, 'nonsense', 'x'), { runs: null, settled: true }, 'asked once, left plain')
  assert.deepEqual(knownRuns(mac, 'ts', `${source}\nconst m`), { runs, settled: false }, 'a block being written keeps the colours it has')
  askForRuns(mac, 'ts', 'const gone = 1', () => assert.fail('no longer wanted'))()
  askForRuns(mac, 'ts', 'x'.repeat(MAX_CODE_CHARS + 1), () => assert.fail('too long'))
  await sleep(60)
  assert.equal(requests.length, 1, 'a row that left the screen asks for nothing')
  fails = 500
  await wanted(mac, 'ts', 'let again')
  assert.equal(knownRuns(mac, 'ts', 'let again').settled, false)
  fails = null
  await wanted(mac, 'ts', 'let again')
  assert.ok(knownRuns(mac, 'ts', 'let again').runs, 'a failure is tried again')
  fails = 404
  const old = client()
  await wanted(old, 'ts', 'let a')
  const before = requests.length
  askForRuns(old, 'ts', 'let b', () => assert.fail('an older computer is not asked again'))
  await sleep(60)
  assert.equal(requests.length, before)
  for (const bad of [
    null,
    {},
    { blocks: [{}] },
    { blocks: [{ language: 'ts', text: 'x'.repeat(MAX_CODE_CHARS + 1) }] },
    { blocks: Array(MAX_CODE_BLOCKS + 1).fill({ language: 'ts', text: '' }) },
  ])
    assert.equal((await post(bad)).status, 400)
}

// Against a server
const sessionId = 'session/1'
let used = false
let connections = 0
const bodies: Record<string, unknown>[] = []
const events = (frames: string[], hold = false) =>
  new Response(
    new ReadableStream({
      async start(controller) {
        for (const frame of frames) {
          controller.enqueue(new TextEncoder().encode(frame))
          await sleep(5)
        }
        if (!hold) controller.close()
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } },
  )
const server = Bun.serve({
  port: 0,
  idleTimeout: 30,
  async fetch(request) {
    const url = new URL(request.url)
    const auth = request.headers.get('authorization')
    if (url.pathname === '/api/remote/handshake') {
      if (used || auth !== `Bearer ${token}`) return Response.json({ error: 'spent' }, { status: 401 })
      used = true
      return Response.json(
        { ok: true, scope: 'full' },
        { headers: { 'Set-Cookie': `brumby_remote_token=${encodeURIComponent('id.secret=')}; Path=/; HttpOnly` } },
      )
    }
    if (auth !== 'Bearer id.secret=') return Response.json({ error: 'Forbidden' }, { status: 403 })
    assert.equal(request.headers.get('cookie'), null)
    if (url.pathname === '/live') {
      connections += 1
      // First dies silently, second closes, third stays.
      return events([`event: tick\ndata: ${connections}\n\n`], connections !== 2)
    }
    if (request.method === 'POST') bodies.push((await request.json()) as Record<string, unknown>)
    if (url.pathname.endsWith('/actions')) return Response.json({ ok: true, result: { delivered: bodies.at(-1)!.message === 'yes' } })
    if (url.pathname === `/api/sessions/${encodeURIComponent(sessionId)}/messages`) {
      return bodies.at(-1)!.message === 'fail'
        ? events(['event: heartbeat\ndata: {}\n\n', 'event: error\ndata: {"error":"Out of credit"}\n\n'])
        : events(['event: heartbeat\ndata: {}\n\n', 'event: session\ndata: {"sessionId":"real"}\n\n'])
    }
    return new Response('<html>', { status: 502 })
  },
})
const origin = `http://localhost:${server.port}`
const link = `${origin}/pair#token=${encodeURIComponent(token)}`
const machine = await pair(fetcher, link, 'smoke')
assert.equal(machine.credential, 'id.secret=')
assert.equal(machine.scope, 'full')
await assert.rejects(pair(fetcher, link, 'smoke'), /already used/)
const client = createClient(machine, fetcher)
await assert.rejects(client.json('/other'), (error: unknown) => error instanceof ApiError && error.status === 502)

const states: Connection[] = []
const ticks: unknown[] = []
const stop = keepStream({ client, path: () => '/live', stallMs: 500, onFrame: (frame) => ticks.push(frame.data), onConnection: (state) => states.push(state) })
await until(() => ticks.length === 3, 'a stream that died and one that closed to be opened again')
stop()
await sleep(100)
assert.equal(connections, 3)
assert.deepEqual([...new Set(states)], ['connecting', 'live'], 'one dropped connection is not reported as offline')

const refused: Connection[] = []
const stopRefused = keepStream({
  client: createClient({ origin, credential: 'revoked' }, fetcher),
  path: () => '/live',
  stallMs: 500,
  onFrame: () => {},
  onConnection: (state) => refused.push(state),
})
await until(() => refused.includes('refused'), 'a revoked phone to be told')
stopRefused()

const session: Session = { sessionId, provider: 'claude', cwd: '/w', isPending: true }
const seen: string[] = []
const hooks = { signal: new AbortController().signal, onAccepted: () => seen.push('accepted'), onSession: (id: string) => seen.push(id) }
await sendTurn(client, session, 'hello', hooks)
assert.deepEqual(seen, ['accepted', 'real'])
const sent = bodies.at(-1)!
assert.equal(sent.detachOnClientAbort, true, 'the turn outlives the phone')
assert.equal(sent.manualPermissions, true, 'a phone never starts a turn that approves itself')
assert.equal(sent.isPendingSession, true)
await sendTurn(client, session, 'look', {
  ...hooks,
  choice: { model: 'opus', effort: 'high' },
  attachments: [{ id: 'p', type: 'blob', mimeType: 'image/jpeg', data: 'AAAA', displayName: 'a.jpg' }],
})
assert.deepEqual([bodies.at(-1)!.model, bodies.at(-1)!.effort, (bodies.at(-1)!.attachments as unknown[]).length], ['opus', 'high', 1])
await assert.rejects(sendTurn(client, session, 'fail', hooks), /Out of credit/)
assert.equal(await steerTurn(client, session, 'yes'), true)
assert.equal(await steerTurn(client, session, 'no'), false)
assert.equal(bodies.at(-1)!.allowInterrupt, false, 'steering never ends the turn instead')
void server.stop(true)
// Xcode drops the whole bundle from the app when one skill breaks these limits, and only Siri would show it.
const skills = new URL('../mobile/ios/NitroUI/Siri/Skills.skillsbundle/Skills/', import.meta.url)
for (const name of readdirSync(skills).filter((name) => name !== '.DS_Store')) {
  assert.match(name, /^(?=.{1,64}$)[a-z0-9]+(-[a-z0-9]+)*$/)
  assert.deepEqual(
    readdirSync(new URL(`${name}/`, skills)).filter((file) => file !== '.DS_Store'),
    ['SKILL.md'],
  )
  const [, named, description, body] =
    /^---\nname: (.+)\ndescription: (.+)\n---\n([\s\S]+)$/.exec(readFileSync(new URL(`${name}/SKILL.md`, skills), 'utf8')) ?? []
  assert.equal(named, name)
  assert.ok(description && description.length <= 1024 && body && body.length <= 10_000, `${name} is over the limits for a Siri skill`)
}

// Rows made again from the same transcript must count as the same, or every update draws them all.
const spoken = [
  { type: 'user', uuid: 'u', message: { role: 'user', content: 'Hello' } },
  { type: 'assistant', uuid: 'a', message: { role: 'assistant', content: [{ type: 'text', text: 'Hi' }] } },
] as never
assert.ok(same(buildRows(structuredClone(spoken)), buildRows(structuredClone(spoken))))
assert.ok(same({ a: 1, run: () => 1 }, { a: 1, run: () => 2 }))
assert.ok(!same({ a: 1 }, { a: 2 }) && !same({ a: 1 }, { b: 1 }) && !same([1], [1, 2]) && !same({ run: () => 1 }, { run: undefined }) && !same(null, {}))

// Markdown inside a message: what is said, and which part of it carries which mark.
const marks = (source: string) => {
  const { text, runs, links } = marked(source)
  return Array.from({ length: runs.length / 4 }, (_, at) => [
    text.slice(runs[at * 4], runs[at * 4 + 1]),
    runs[at * 4 + 2],
    runs[at * 4 + 2] === RUN.link ? links[runs[at * 4 + 3]!] : runs[at * 4 + 3],
  ])
}
assert.deepEqual(marks('a **bold** and *thin* `x*y` ~~gone~~'), [
  ['bold', RUN.bold, 0],
  ['thin', RUN.italic, 0],
  ['x*y', RUN.code, 0],
  ['gone', RUN.strike, 0],
])
for (const plain of ['2*3*4', 'snake_case_name', 'a * b * c', '**open', '`open', 'C:\\Users'])
  assert.deepEqual([marked(plain).text, marked(plain).runs], [plain, []], plain)
assert.deepEqual(marks('See [the page](https://a.test/b_(c)).'), [['the page', RUN.link, 'https://a.test/b_(c)']])
assert.deepEqual(marks('(https://a.test/x).'), [['https://a.test/x', RUN.link, 'https://a.test/x']])
for (const unsafe of ['[go](javascript:alert(1))', '[go](brumby://pair?url=x)', '[go](src/app.ts)', '[go](tel:123)'])
  assert.deepEqual([marked(unsafe).text, marked(unsafe).links], ['go', []], unsafe)
assert.equal(marked('1. one\n   - two\n- [x] done').text, '1.\tone\n◦\ttwo\n☑\tdone')
assert.deepEqual(marks('> held\n\nafter'), [
  ['held', RUN.quote, 1],
  ['after', RUN.gap, 0],
])
assert.deepEqual(tableAt(['| a | b |', '|---|:-:|', '| 1 | x \\| y |', '| 2 |', 'end'], 0), {
  table: {
    head: ['a', 'b'],
    body: [
      ['1', 'x | y'],
      ['2', ''],
    ],
  },
  lines: 4,
})
assert.equal(tableAt(['a | b', 'no rule'], 0), null)
// A line of marks that never close must not take the square of its length.
for (const long of [
  '*a '.repeat(20_000),
  '[a'.repeat(20_000),
  '`a '.repeat(20_000),
  '_a '.repeat(20_000),
  '**a '.repeat(20_000),
  'https://a.test/'.repeat(4_000) + ')'.repeat(20_000),
]) {
  const began = performance.now()
  marked(long)
  assert.ok(performance.now() - began < 400, `${long.slice(0, 8)} took ${Math.round(performance.now() - began)} ms`)
}

// Changes to files
const patch = patchLines('diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -3,3 +3,3 @@ main()\n same\n-old\n+new\n--- a\n\\ No newline at end of file\n')
assert.deepEqual(patch, {
  text: 'main()\nsame\nold\nnew\n-- a',
  kinds: [LINE.hunk, LINE.same, LINE.removed, LINE.added, LINE.removed],
  numbers: [0, 3, 4, 4, 5],
})
assert.deepEqual(replacedLines('a\nb\nc', 'a\nB\nc'), { text: 'a\nb\nB\nc', kinds: [0, 2, 1, 0], numbers: [] })
assert.deepEqual(replacedLines('a\na', 'a'), { text: 'a\na', kinds: [0, 2], numbers: [] })
assert.equal(markedLines('just text'), null)
assert.equal(markedLines('- one\n- two\n+ one\n+ 2')?.text, 'one\ntwo\n2')
assert.deepEqual(pieces({ text: 'a\nb\nc', kinds: [0, 1, 2], numbers: [1, 2, 3] }, 2), [
  { text: 'a\nb', kinds: [0, 1], numbers: [1, 2] },
  { text: 'c', kinds: [2], numbers: [3] },
])
assert.deepEqual(editsOf({ file_path: '/x.ts', old_string: 'a', new_string: 'b' }), { path: '/x.ts', diff: { text: 'a\nb', kinds: [2, 1], numbers: [] } })
assert.equal(editsOf({ command: 'ls' }), null)
assert.equal(editsOf({ path: '/x' }), null)

console.log('mobile client smoke passed')
