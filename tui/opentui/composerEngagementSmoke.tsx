/** @jsxImportSource @opentui/react */
// A workspace left with its composer open must not start a provider when it comes back. "Open" is
// saved and restored, so taking it for intent spawned a Claude CLI and every MCP server it
// configures (~650MB) at launch, and again for each session a tab switch passed. Typing is intent.
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Session } from '../../lib/types'
import { act, testRender } from './testRender'

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'brumby-composer-engagement-')))
const data = path.join(root, '.brumby-data')
mkdirSync(data, { recursive: true })
writeFileSync(path.join(data, 'provider.json'), JSON.stringify({ provider: 'claude', providerInstanceId: 'claude' }))
const sessions: Session[] = Array.from({ length: 3 }, (_, index) => ({
  sessionId: `engagement-${index}`,
  provider: 'claude' as const,
  cwd: root,
  summary: `Engagement fixture ${index}`,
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
              selectedSessionKey: 'claude:engagement-0',
              openTabSessions: sessions,
              splitPaneCount: 1,
              splitPinnedKeys: ['claude:engagement-0'],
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
const warmed: string[] = []
const affordances: string[] = []
const service = await import('../../lib/tui/service')
mock.module('../../lib/tui/service', () => ({
  ...service,
  prewarmTuiSession: async (session: Session) => {
    warmed.push(session.sessionId)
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
  readTuiComposerAffordancesAsync: async (session: Session) => {
    affordances.push(session.sessionId)
    return { commands: [], options: { permissionModes: [], currentPermissionMode: null } }
  },
}))
const metadataClient = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({ ...metadataClient, readTuiSessionMetadataAsync: async () => ({ currentModel: null, contextUsage: null }) }))

const { default: OpenTuiApp } = await import('./App')
const setup = await testRender(<OpenTuiApp />, { width: 140, height: 40, kittyKeyboard: true })
const settle = async (ms: number) => {
  for (const until = Date.now() + ms; Date.now() < until;) {
    await act(async () => {
      await setup.flush()
      await new Promise((resolve) => setTimeout(resolve, 16))
    })
  }
}
const textarea = () => setup.renderer.root.findDescendantById('composer-textarea') as { focused: boolean; plainText: string } | undefined

await settle(1_500)
assert.equal(textarea()?.focused, true, `the restored composer must be open, or this proves nothing\n${setup.captureCharFrame()}`)
assert.deepEqual([warmed, affordances], [[], []], 'restoring an open composer started a provider')

act(() => {
  setup.mockInput.pressKey('h')
})
await settle(300)
assert.equal(textarea()?.plainText, 'h')
assert.deepEqual([warmed, affordances], [['engagement-0'], ['engagement-0']], 'the first keystroke must warm the session, once, then read its commands')
act(() => {
  setup.mockInput.pressKey('i')
})
await settle(200)
assert.equal(warmed.length, 1)

// Selecting another session is not use either; opening the composer on it is.
const rows = setup.captureCharFrame().split('\n')
const row = rows.findIndex((line) => /Engagement fixture 1\s+▣/.test(line))
await act(async () => {
  await setup.mockMouse.click(rows[row]!.indexOf('Engagement fixture 1') + 3, row)
})
await settle(1_000)
assert.match(setup.captureCharFrame(), /claude · Engagement fixture 1/)
assert.deepEqual([warmed, affordances], [['engagement-0'], ['engagement-0']], 'selecting a session started a provider')
act(() => {
  setup.mockInput.pressKey('c')
})
await settle(300)
assert.deepEqual(
  [warmed, affordances],
  [
    ['engagement-0', 'engagement-1'],
    ['engagement-0', 'engagement-1'],
  ],
)
console.log('composer engagement smoke passed')
process.exit(0)
