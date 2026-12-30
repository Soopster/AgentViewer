/** @jsxImportSource @opentui/react */
// Pair on this session in the TUI: who else is here, the comment thread, and
// writing a comment with c (typed letters go to the comment, not to shortcuts).
import React from 'react'
import assert from 'node:assert/strict'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'
import type { Presence, SessionComment } from '../../lib/multiplayer/model'
import type { PluginMultiplayerService } from '../../lib/plugins/multiplayer'

const now = Date.now()
const presence: Presence[] = [
  { clientId: 'me', name: 'Luke', kind: 'tui', device: null, sessionKey: 'claude:s1', at: now },
  { clientId: 'web-1', name: 'Ada', kind: 'web', device: 'iPhone', sessionKey: 'claude:s1', at: now },
  { clientId: 'web-2', name: 'Bo', kind: 'web', device: null, sessionKey: 'codex:other', at: now },
]
const comments: SessionComment[] = [
  { id: 'c1', sessionKey: 'claude:s1', messageUuid: null, author: 'Ada', clientId: 'web-1', device: 'iPhone', text: 'why does this retry forever?', at: now },
]
const sent: string[] = []
const service: PluginMultiplayerService = {
  self: () => ({ clientId: 'me', name: 'Luke', kind: 'tui' }),
  setName: () => {},
  heartbeat: async () => presence,
  presence: async () => presence,
  comments: async () => comments,
  comment: async (key, text) => {
    sent.push(`${key}|${text}`)
    const comment = { ...comments[0]!, id: `c${comments.length + 1}`, author: 'Luke', clientId: 'me', device: null, text }
    comments.push(comment)
    return comment
  },
}
const { module } = await import('../../plugins/multiplayer/tui')
const View = module.views.multiplayer!
let keys: ((key: { name: string; sequence: string; ctrl: boolean; shift: boolean; meta: boolean }) => unknown) | null = null
const view = await testRender(
  <View
    pluginId="multiplayer"
    surfaceId="multiplayer"
    instanceId="m"
    placement="overlay"
    target={{ sessionKey: null, cwd: null }}
    theme={DARK_THEME}
    accent={DARK_THEME.cyan}
    syntaxStyle={null}
    width={120}
    height={30}
    focused
    zIndex={60}
    services={{ multiplayer: service, session: { session: { sessionId: 's1', provider: 'claude', summary: 'Retry loop' } as never } }}
    useState={((name: string, initial: unknown) => React.useState(initial)) as never}
    onDispose={() => () => {}}
    registerKeys={(handler) => {
      keys = handler as never
    }}
    setCapture={() => {}}
    runCommand={() => false}
    close={() => {}}
  />,
  { width: 120, height: 30 },
)
const press = async (sequence: string, name = sequence) => {
  await act(async () => {
    keys?.({ name, sequence, ctrl: false, shift: false, meta: false })
  })
  await act(async () => {
    await view.flush()
  })
}
const waitFor = async (what: string, predicate: (frame: string) => boolean) => {
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline && !predicate(view.captureCharFrame())) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    await act(async () => {
      await view.flush()
    })
  }
  assert(predicate(view.captureCharFrame()), `${what}:\n${view.captureCharFrame()}`)
}
try {
  await waitFor(
    'presence and thread',
    (frame) =>
      frame.includes('Here now: Ada on iPhone') && frame.includes('Elsewhere: Bo in a browser') && frame.includes('Ada (iPhone): why does this retry forever?'),
  )
  assert(!view.captureCharFrame().includes('Luke in the terminal'), 'this client listed itself')
  await press('c')
  for (const letter of 'no, q is a typo') await press(letter, letter === ' ' ? 'space' : letter)
  await waitFor('draft', (frame) => frame.includes('Comment › no, q is a typo'))
  await press('\r', 'return')
  await waitFor('sent', (frame) => frame.includes('Luke: no, q is a typo'))
  assert.deepEqual(sent, ['claude:s1|no, q is a typo'], 'the comment was not sent once, whole')
  console.log('Pair TUI: who is here and elsewhere, the thread, and a typed comment sent whole.')
} finally {
  act(() => view.renderer.destroy())
}
process.exit(0)
