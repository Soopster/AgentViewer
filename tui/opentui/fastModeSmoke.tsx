/** @jsxImportSource @opentui/react */
// /fast in the real app: per chat, refused on a model without it, shown in the dock, and sent on the turn.
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Session } from '../../lib/types'
import { act, testRender } from './testRender'

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'brumby-fast-mode-')))
const data = path.join(root, '.brumby-data')
mkdirSync(data, { recursive: true })
writeFileSync(path.join(data, 'provider.json'), JSON.stringify({ provider: 'claude', providerInstanceId: 'claude' }))
const sessions: Session[] = Array.from({ length: 3 }, (_, index) => ({
  sessionId: `fast-${index}`,
  provider: 'claude' as const,
  cwd: root,
  summary: `Fast fixture ${index}`,
  firstPrompt: 'x',
  lastModified: Date.now() - index * 1_000,
}))
writeFileSync(
  path.join(data, 'spaces.json'),
  JSON.stringify({
    version: 1,
    activeSpaceId: 's',
    spaces: [
      {
        id: 's',
        name: 'fixture',
        cwd: root,
        activeWorkspaceId: 'w',
        workspaces: [
          {
            id: 'w',
            name: '1',
            values: {
              workspaceLaunched: true,
              workspaceHasSession: true,
              composerActive: true,
              focusedPane: 'messages',
              selectedSessionKey: 'claude:fast-0',
              openTabSessions: sessions,
              splitPaneCount: 1,
              splitPinnedKeys: ['claude:fast-0'],
            },
          },
        ],
      },
    ],
  }),
)
process.chdir(root)

const bunTestSpecifier = 'bun:test'
const { mock } = (await import(bunTestSpecifier)) as { mock: { module(specifier: string, factory: () => unknown): void } }
const models = [
  { value: 'quick', displayName: 'Quick', description: '', supportsFastMode: true },
  { value: 'plain', displayName: 'Plain', description: '' },
]
let model = 'plain'
const sent: Array<{ sessionId: string; fastMode?: boolean }> = []
const service = await import('../../lib/tui/service')
mock.module('../../lib/tui/service', () => ({
  ...service,
  prewarmTuiSession: async () => {},
  readTuiSessionMetadata: async () => ({ currentModel: model, contextUsage: null, models }),
  streamTuiSessionTurn: async (session: Session, body: Record<string, unknown>) => {
    sent.push({ sessionId: session.sessionId, fastMode: body.fastMode as boolean | undefined })
    return new Response(new ReadableStream<Uint8Array>({ start: (controller) => controller.close() }))
  },
}))
const detailClient = await import('./sessionDetailWorkerClient')
mock.module('./sessionDetailWorkerClient', () => ({
  ...detailClient,
  readTuiSessionsAsync: async () => sessions,
  readTuiSessionDetailAsync: async (session: Session) => ({ info: session, rawMessages: [], threadedMessages: [], transcriptCards: [], contextUsage: null }),
  formatTranscriptCardsAsync: async () => [],
  getTranscriptCardsSync: () => [],
  warmTranscriptAsync: async () => {},
  readTuiComposerAffordancesAsync: async () => ({ commands: [], options: { permissionModes: [], currentPermissionMode: null } }),
}))
const metadataClient = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({
  ...metadataClient,
  readTuiSessionMetadataAsync: async () => ({ currentModel: model, contextUsage: null, models }),
}))

const { default: OpenTuiApp } = await import('./App')
const setup = await testRender(<OpenTuiApp />, { width: 240, height: 40, kittyKeyboard: true })
const settle = async (ms: number) => {
  for (const until = Date.now() + ms; Date.now() < until;) {
    await act(async () => {
      await setup.flush()
      await new Promise((resolve) => setTimeout(resolve, 16))
    })
  }
}
const textarea = () => setup.renderer.root.findDescendantById('composer-textarea') as { focused: boolean; plainText: string } | undefined

const type = async (text: string) => {
  await act(async () => {
    await setup.mockInput.typeText(text)
  })
  await settle(200)
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle(500)
}
const frame = () => setup.captureCharFrame()
await settle(1_500)
assert.equal(textarea()?.focused, true, `the composer must be open\n${frame()}`)

await type('/fast on')
assert.match(frame(), /plain has no fast mode/)
assert(!frame().includes('fast:on'), 'a model without fast mode was switched on')

model = 'quick'
await type('/fast on')
assert.match(frame(), /fast:on/, `the dock does not show it\n${frame()}`)
assert.equal(textarea()?.plainText, '')
assert.deepEqual(sent, [], '/fast is a setting, not a prompt')
await type('hello')
assert.deepEqual(sent, [{ sessionId: 'fast-0', fastMode: true }])

// It is billed, so another chat starts without it.
const rows = frame().split('\n')
const row = rows.findIndex((line) => /Fast fixture 1\s+▣/.test(line))
await act(async () => {
  await setup.mockMouse.click(rows[row]!.indexOf('Fast fixture 1') + 3, row)
})
await settle(1_000)
const dock = frame()
  .split('\n')
  .findIndex((line) => line.includes('To:─Fast─fixture─1'))
assert(dock > 0, `the composer did not follow the selection\n${frame()}`)
await act(async () => {
  await setup.mockMouse.click(20, dock + 1)
})
await settle(400)
assert(!frame().includes('fast:on'), 'fast mode leaked into another chat')
await type('there')
assert.deepEqual(sent.at(-1), { sessionId: 'fast-1', fastMode: undefined })
console.log('fast mode smoke passed')
process.exit(0)
