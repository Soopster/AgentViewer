// What a streaming turn costs. Drives the real root with a long session open and a
// provider streaming at STREAM_DELTAS_PER_SEC, and reports process CPU, root renders and
// React render time per second of streaming, for each kind of delta a provider sends.
//
//   npm run tui:streamperf
//   STREAM_DEBUG_FRAMES=1   what asked for each frame, and whether it changed anything
//   STREAM_KIND=quiet|text|subagent|tool-input|tools   one kind (default: each in its own process)
//   STREAM_REACT_DEV=1   React's development build, for its render times and INPUT_COUNT_RENDERS=1.
//                        The default is the production build the app ships with, which costs about half.
//   STREAM_TURN=60   tool calls the running turn has already finished, as in a long agent turn
//   STREAM_SECONDS=8 STREAM_MESSAGES=600 STREAM_DELTAS_PER_SEC=100
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import { installRenderCounts } from './renderCounts'
import type { Session } from '../../lib/types'
import type { TuiDensity } from '../theme'

const KINDS = ['quiet', 'text', 'subagent', 'tool-input', 'tools'] as const
type Kind = (typeof KINDS)[number]
const kind = process.env.STREAM_KIND as Kind | undefined
const seconds = Number(process.env.STREAM_SECONDS) || 6
const messageCount = Number(process.env.STREAM_MESSAGES) || 400
const perSecond = Number(process.env.STREAM_DELTAS_PER_SEC) || 100

if (!kind) {
  for (const each of KINDS) {
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, STREAM_KIND: each }, encoding: 'utf8' })
    const line = child.stdout.split('\n').find((text) => text.startsWith('{'))
    console.log(line ?? `${each} failed:\n${child.stderr.slice(-2000)}`)
    if (!line) process.exitCode = 1
  }
  process.exit()
}

// Before anything imports React. The development build also logs every render to a performance
// timeline and diffs its props, which was a third of what this measured.
const development = process.env.STREAM_REACT_DEV === '1' || process.env.INPUT_COUNT_RENDERS === '1'
if (development) (console as { timeStamp?: unknown }).timeStamp = undefined
else (await import('./reactProduction')).installReactProductionBuild()
const renderCounter = installRenderCounts()
const { createElement, Profiler } = await import('react')

const cwd = mkdtempSync(path.join(tmpdir(), 'brumby-stream-perf-'))
process.chdir(cwd)
const { createTestRenderer } = await import('@opentui/core/testing')
const { createRoot } = await import('@opentui/react')
const { installFrameRequests } = await import('./frameRequests')
installFrameRequests()
const bunTestSpecifier = 'bun:test'
const { mock } = (await import(bunTestSpecifier)) as { mock: { module(specifier: string, factory: () => unknown): void } }
const { buildInputPerfMessages } = await import('./inputPerfFixture')
const { buildThreadedMessages } = await import('../../lib/threading')
const { formatTranscriptCards } = await import('../format')

const session = {
  sessionId: 'stream-perf-session',
  provider: 'claude' as const,
  cwd,
  summary: 'Stream performance',
  firstPrompt: 'Stream performance',
  lastModified: Date.UTC(2026, 0, 1),
}
const sessions = [
  session,
  ...Array.from({ length: Number(process.env.STREAM_SESSIONS) || 60 }, (_, index) => ({
    ...session,
    sessionId: `stream-perf-idle-${index}`,
    summary: `Idle ${index}`,
    lastModified: session.lastModified - index * 60_000,
  })),
]
const rawMessages = buildInputPerfMessages('realistic', messageCount, session.sessionId)
const threadedMessages = buildThreadedMessages(rawMessages)
const cards = new Map<TuiDensity, ReturnType<typeof formatTranscriptCards>>()
const cardsFor = (density: TuiDensity) => {
  if (!cards.has(density)) cards.set(density, formatTranscriptCards(threadedMessages, density))
  return cards.get(density)!
}
const detailFor = (target: Session, density: TuiDensity = 'balanced', showToolCalls = true) => ({
  info: sessions.find((candidate) => candidate.sessionId === target.sessionId) ?? session,
  rawMessages,
  threadedMessages,
  transcriptCards: cardsFor(density),
  transcriptCardsDensity: density,
  transcriptCardsShowToolCalls: showToolCalls,
  contextUsage: null,
})

const encoder = new TextEncoder()
let push: (payload: unknown) => void = () => {}
const body = new ReadableStream<Uint8Array>({
  start(controller) {
    push = (payload) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`))
  },
})
const detailClient = await import('./sessionDetailWorkerClient')
mock.module('./sessionDetailWorkerClient', () => ({
  ...detailClient,
  readTuiSessionsAsync: async () => sessions,
  readTuiSessionDetailAsync: async (target: Session, density: TuiDensity, tools: boolean) => detailFor(target, density, tools),
  formatTranscriptCardsAsync: async (_session: Session, _threaded: object, density: TuiDensity) => cardsFor(density),
  getTranscriptCardsSync: (_session: Session, _threaded: object, density: TuiDensity) => cardsFor(density),
  warmTranscriptAsync: async () => {},
  readTuiSubagentSummariesAsync: async () => [],
}))
const metadataClient = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({ ...metadataClient, readTuiSessionMetadataAsync: async () => ({ currentModel: null, contextUsage: null }) }))
const service = await import('../../lib/tui/service')
mock.module('../../lib/tui/service', () => ({
  ...service,
  readTuiSessions: async () => sessions,
  readTuiSessionDetail: async (target: Session) => detailFor(target),
  readTuiSessionMetadata: async () => ({ models: [], currentModel: null, contextUsage: null }),
  readTuiRuntimeActivity: async () => ({ running: [], waiting: [], attention: [] }),
  listTuiRunningSessions: async () => [],
  prewarmTuiSession: async () => {},
  readTuiSlashCommands: async () => [],
  readTuiComposerOptions: async () => ({ agents: [], models: [] }),
  streamTuiSessionTurn: async () => new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
}))

const { default: OpenTuiApp, readRootRenderCount } = await import('./App')
let renderMs = 0
let worst = 0
let commits = 0
const setup = await createTestRenderer({ width: 180, height: 50, kittyKeyboard: true })
createRoot(setup.renderer).render(
  // No JSX in this file: it would import React's runtime ahead of the build chosen above.
  createElement(
    Profiler,
    {
      id: 'root',
      onRender: (_id, _phase, actual) => {
        commits += 1
        renderMs += actual
        worst = Math.max(worst, actual)
      },
    },
    createElement(OpenTuiApp),
  ),
)
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
await wait(2500)
setup.mockInput.pressKey('c')
await wait(300)
await setup.mockInput.typeText('stream a reply')
await wait(100)
setup.mockInput.pressEnter()
await wait(500)
if (!setup.captureCharFrame().includes('stream a reply')) throw new Error(`The turn did not start:\n${setup.captureCharFrame()}`)

const SENTENCES = [
  'The reader mounts a window of cards and moves it as you scroll. ',
  'Each `flush` hands the newest text to the **window** that shows it.\n',
  '- a list item with some words in it\n',
  '\n```ts\nconst value = compute(input)\n```\n\n',
]
const runTool = (index: number) => {
  const id = `done-${index}`
  const command = JSON.stringify({ command: `sed -n ${index},200p lib/file-${index}.ts` })
  push({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id, name: 'Bash', input: {} } } })
  push({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: command } } })
  push({ type: 'stream_event', event: { type: 'content_block_stop', index: 0 } })
  push({
    type: 'user',
    uuid: `result-${index}`,
    message: {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: id, content: Array.from({ length: 60 }, (_, line) => `line ${line} of the file this call read`).join('\n') },
      ],
    },
  })
}
const finishedTools = Number(process.env.STREAM_TURN) || 0
for (let index = 0; index < finishedTools; index += 1) runTool(index)
if (kind === 'text') push({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } })
if (kind === 'tool-input')
  push({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tool-1', name: 'Write', input: {} } } })
if (kind === 'tool-input')
  push({
    type: 'stream_event',
    event: { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: `{"file_path":"${cwd}/a.ts","content":"` } },
  })
const send = (index: number) => {
  if (kind === 'tools') return runTool(finishedTools + index)
  const text = SENTENCES[index % SENTENCES.length]!
  if (kind === 'tool-input')
    push({
      type: 'stream_event',
      event: { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(text).slice(1, -1) } },
    })
  else
    push({
      type: 'stream_event',
      ...(kind === 'subagent' ? { parent_tool_use_id: 'agent-1' } : {}),
      event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    })
}
await wait(finishedTools ? 1500 : 300)
renderMs = 0
worst = 0
commits = 0
// Frames drawn, and those that left every cell as it was. Truecolour, so moving markers write their own cells.
Object.defineProperty(setup.renderer, 'capabilities', { configurable: true, get: () => ({ rgb: true }) })
type Loop = { loop(...args: unknown[]): Promise<void>; requestRender(): void }
const internals = setup.renderer as unknown as Loop
const { loop, requestRender } = internals
const hash = (globalThis as unknown as { Bun: { hash(data: ArrayBufferView): bigint } }).Bun.hash
const cells = () => {
  try {
    return setup.renderer.currentRenderBuffer.withBuffers(({ char, fg, bg, attributes }) => [char, fg, bg, attributes].map(hash).join())
  } catch {
    return null
  }
}
let frames = 0,
  unchanged = 0
let look: string | null = null,
  asked: string | null = null,
  drawn: string | null = null
const reasons = new Map<string, number>()
const judge = () => {
  const now = cells()
  if (drawn === null || now === null) return
  if (now === look) unchanged += 1
  const reason = `${now === look ? 'unchanged' : 'changed'} ${drawn}`
  reasons.set(reason, (reasons.get(reason) ?? 0) + 1)
  look = now
}
internals.requestRender = function () {
  if (process.env.STREAM_DEBUG_FRAMES && asked === null)
    asked = (new Error().stack ?? '')
      .split('\n')
      .slice(2, 14)
      .map((line) => line.trim().replace(/^at |\(?\/.*\/(?=[^/]+$)/g, ''))
      .join(' < ')
  return requestRender.call(this)
}
// The screen as a frame finds it is what the one before left.
internals.loop = function (...args) {
  judge()
  drawn = asked ?? 'a frame'
  asked = null
  frames += 1
  return loop.apply(this, args)
}
renderCounter?.start()
const roots = readRootRenderCount()
const cpu = process.cpuUsage()
const started = performance.now()
let sent = 0
while (performance.now() - started < seconds * 1000) {
  const due = Math.floor(((performance.now() - started) / 1000) * perSecond)
  while (kind !== 'quiet' && sent < due) send(sent++)
  await wait(4)
}
const used = process.cpuUsage(cpu)
renderCounter?.stop()
const elapsed = (performance.now() - started) / 1000
const round = (value: number) => Math.round(value * 10) / 10
console.log(
  JSON.stringify({
    kind,
    sent,
    seconds: round(elapsed),
    cpuMsPerSec: round((used.user + used.system) / 1000 / elapsed),
    rootRendersPerSec: round((readRootRenderCount() - roots) / elapsed),
    framesPerSec: round(frames / elapsed),
    unchangedFrames: unchanged,
    ...(development ? { commitsPerSec: round(commits / elapsed), renderMsPerSec: round(renderMs / elapsed), worstRenderMs: round(worst) } : {}),
  }),
)
renderCounter?.report(sent, 'delta')
if (process.env.STREAM_DEBUG_FRAMES) for (const [reason, count] of [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.error(`${count}x ${reason}`)
if (process.env.STREAM_DEBUG_FRAME) {
  await setup.flush()
  console.log(setup.captureCharFrame())
}
if (process.env.STREAM_MEMORY) {
  const { heapStats } = await import('bun:jsc' as string)
  const foot = () => {
    const o = spawnSync('footprint', [String(process.pid)], { encoding: 'utf8' }).stdout
    return /Footprint: ([\d.]+ \w+)/.exec(o)?.[1]
  }
  const before = foot(),
    h0 = heapStats().heapSize
  ;(globalThis as any).Bun.gc(true)
  await wait(300)
  ;(globalThis as any).Bun.gc(true)
  await wait(1500)
  const h = heapStats()
  const mb = (n: number) => Math.round((n / 1048576) * 10) / 10
  console.log(
    `MEM foot ${before} -> ${foot()} heap ${mb(h0)} -> ${mb(h.heapSize)} extra ${mb(h.extraMemorySize)}`,
    Object.entries(h.objectTypeCounts as Record<string, number>)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 9)
      .map((x) => x.join(':'))
      .join(' '),
  )
  if (process.env.STREAM_HEAP) await (globalThis as any).Bun.write(process.env.STREAM_HEAP, JSON.stringify((globalThis as any).Bun.generateHeapSnapshot('v8')))
}
process.exit(0)
