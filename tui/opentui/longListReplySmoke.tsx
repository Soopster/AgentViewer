/** @jsxImportSource @opentui/react */
// A long reply that is a list settles once it is shown.
//
// Its rows are estimated until they are drawn. When the list turned out shorter than estimated, the view was for one
// frame past the end of the transcript; the list took that for being far off screen, dropped its rows, came back at the
// estimate, and did it again for as long as the reply was on screen.
import React from 'react'
import { testRender, act } from './testRender'
import { mkdtempSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import type { Session } from '../../lib/types'

const fail = (message: string): never => {
  console.error(message)
  process.exit(1)
}

const session = (index: number): Session => ({
  sessionId: `long-list-${index}`,
  provider: 'claude',
  cwd: root,
  summary: `Long list ${index}`,
  firstPrompt: `Long list ${index}`,
  lastModified: Date.now() - index * 1_000,
})
const root = mkdtempSync(path.join(tmpdir(), 'brumby-long-list-'))
mkdirSync(path.join(root, '.brumby-data'), { recursive: true })
writeFileSync(path.join(root, '.brumby-data', 'provider.json'), JSON.stringify({ provider: 'claude', providerInstanceId: 'claude' }))
process.chdir(root)
const sessions = Array.from({ length: 8 }, (_, index) => session(index))

const { sessionIdentityKey } = await import('./sessionIdentity')
const bunTestSpecifier = 'bun:test'
const { mock } = (await import(bunTestSpecifier)) as { mock: { module(specifier: string, factory: () => unknown): void } }
const detailClient = await import('./sessionDetailWorkerClient')
const { buildThreadedMessages } = await import('../../lib/threading')
const { formatTranscriptCards } = await import('../format')
const ITEMS = 560
const longList = `# Plan\n\n${Array.from({ length: ITEMS }, (_, index) => `- item ${index} ${'word '.repeat(10 + ((index * 7) % 9))}`).join('\n\n')}`
const detailOf = (target: Session) => {
  const rawMessages = Array.from({ length: 240 }, (_, index) => ({
    type: index % 2 ? ('assistant' as const) : ('user' as const),
    uuid: `${target.sessionId}-${index}`,
    session_id: target.sessionId,
    message: { role: index % 2 ? ('assistant' as const) : ('user' as const), content: index === 239 ? longList : `${target.sessionId} says ${index}` },
    parent_tool_use_id: null,
    timestamp: new Date(1_700_000_000_000 + index * 1000).toISOString(),
  }))
  const threadedMessages = buildThreadedMessages(rawMessages as never)
  return { info: target, rawMessages, threadedMessages, transcriptCards: formatTranscriptCards(threadedMessages), contextUsage: null }
}
mock.module('./sessionDetailWorkerClient', () => ({
  ...detailClient,
  readTuiSessionsAsync: async () => sessions,
  readTuiSessionDetailAsync: async (target: Session) => detailOf(target),
  warmTranscriptAsync: async () => {},
  readTuiComposerAffordancesAsync: async () => ({ commands: [], options: { permissionModes: [], currentPermissionMode: null } }),
}))
const metadataClient = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({ ...metadataClient, readTuiSessionMetadataAsync: async () => ({ currentModel: null, contextUsage: null }) }))

const { default: OpenTuiApp } = await import('./App')
const { MarkdownRenderable } = await import('@opentui/core')
let dropped = 0
const { destroy } = MarkdownRenderable.prototype
MarkdownRenderable.prototype.destroy = function (this: InstanceType<typeof MarkdownRenderable>) {
  dropped += 1
  return destroy.call(this)
}
const setup = await testRender(<OpenTuiApp />, { width: 140, height: 44, kittyKeyboard: true })
const settle = async (ms: number) => {
  const until = Date.now() + ms
  while (Date.now() < until) {
    // `flush` waits for the screen to stop changing, which is what never happened.
    await act(async () => {
      await setup.renderOnce()
      await new Promise((resolve) => setTimeout(resolve, 8))
    })
  }
}
await settle(2500)

const scrollbox = () =>
  setup.renderer.root.findDescendantById('transcript-scroll') as unknown as {
    scrollTop: number
    scrollHeight: number
    x: number
    y: number
    viewport: { height: number }
    content: { getChildren(): unknown[] }
  }
const items = () => [...setup.captureCharFrame().matchAll(/item (\d+)/g)].map((match) => Number(match[1]))
const press = (key: string) =>
  act(() => {
    setup.mockInput.pressKey(key)
  })

press('j')
await settle(3000)
if (items().at(-1) !== ITEMS - 1) fail(`the end of the list is not on screen\n${setup.captureCharFrame()}`)
const height = scrollbox().scrollHeight
dropped = 0
await settle(1500)
if (dropped || scrollbox().scrollHeight !== height)
  fail(`the list never settled: ${dropped} items were dropped, ${height} rows became ${scrollbox().scrollHeight}`)

const { x, y } = scrollbox()
let first = items()[0]!
for (let tick = 0; tick < 40; tick += 1) {
  await act(async () => {
    await setup.mockMouse.scroll(x + 10, y + 5, 'up')
  })
  await settle(16)
  const now = items()[0]
  if (now === undefined || now > first) fail(`tick ${tick} moved the text from item ${first} to ${now}`)
  first = now!
}
if (first > ITEMS - 30) fail(`40 wheel ticks only reached item ${first}`)
console.log('long list reply smoke passed')
process.exit(0)
