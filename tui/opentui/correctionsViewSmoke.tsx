/** @jsxImportSource @opentui/react */
// The Correction Memory panel: list, two-press delete and learn, mute, accept, evidence opening.
import React from 'react'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'
import { module as corrections } from '../../plugins/corrections/tui'
import { createCorrections } from '../../lib/corrections/service'
import { correctionsStore } from '../../lib/corrections/store'
import type { CorrectionRule } from '../../lib/corrections/types'
import type { TuiPluginViewProps, TuiPluginKeyHandler } from './shell/pluginTypes'

const dir = await mkdtemp(path.join(tmpdir(), 'corrections-view-')),
  cwd = '/repo'
const store = correctionsStore(() => dir)
const rule = (id: string, text: string, status: CorrectionRule['status']): CorrectionRule => ({
  id,
  version: 1,
  text,
  appliesWhen: { keywords: [], paths: [], tools: [] },
  scope: 'repo',
  repo: '/repo',
  status,
  author: 'learned',
  evidence: [
    {
      candidateId: `c-${id}`,
      provider: 'codex',
      sessionId: `s-${id}`,
      sessionKey: `codex:s-${id}`,
      uuid: `u-${id}`,
      excerpt: `pushback for ${id}`,
      ts: 1_700_000_000_000,
    },
  ],
  createdAt: 1,
  updatedAt: 1,
  injections: 0,
  recurrences: { injected: 0, notInjected: 0 },
  ...(status === 'active' ? { activatedAt: 1 } : {}),
})
await store.update((state) => {
  state.rules.push(rule('a', 'Never mock the database in tests', 'active'), rule('b', 'Reuse helpers in lib before writing new ones', 'proposed'))
  return true
})
let mined = 0
const native = createCorrections({
  store,
  repoRoot: async () => '/repo',
  enabled: () => true,
  readExchanges: async () => [],
  ask: async () => {
    mined++
    return '{"results":[]}'
  },
})
const service = {
  ...native.service,
  mine: async (c: string, s?: AbortSignal) => {
    mined++
    return native.service.mine(c, s)
  },
}
let opened: { sessionId: string } | undefined
let handler: TuiPluginKeyHandler | null = null
function Harness() {
  const View = corrections.views.corrections!
  const props: TuiPluginViewProps = {
    pluginId: 'corrections',
    surfaceId: 'corrections',
    instanceId: 'c',
    placement: 'panel',
    target: { cwd, sessionKey: null },
    services: {
      corrections: service,
      repository: { cwd, sessionId: null },
      'session-navigation': {
        open: (source: typeof opened) => {
          opened = source
        },
      } as never,
    },
    theme: DARK_THEME,
    accent: DARK_THEME.cyan,
    syntaxStyle: null,
    width: 130,
    height: 30,
    focused: true,
    zIndex: 50,
    useState: ((_name: string, initial: unknown) => React.useState(initial)) as never,
    onDispose: () => () => {},
    registerKeys: (value) => {
      handler = value
    },
    setCapture: () => {},
    runCommand: () => false,
    close: () => {},
  }
  return <View {...props} />
}
const setup = await testRender(<Harness />, { width: 130, height: 30 })
async function waitFor(label: string, test: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 100; i++) {
    let ok = false
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
      await setup.flush()
      ok = await test()
    })
    if (ok) return
  }
  throw new Error(`${label}\n${setup.captureCharFrame()}`)
}
async function key(name: string) {
  await act(async () => {
    handler?.({ name, sequence: name, ctrl: false, shift: false })
    await new Promise((resolve) => setTimeout(resolve, 30))
    await setup.flush()
  })
}
const ruleOf = async (id: string) => (await store.read()).rules.find((item) => item.id === id)
try {
  await waitFor(
    'rules listed',
    () => setup.captureCharFrame().includes('Never mock the database') && setup.captureCharFrame().includes('1 active · 1 proposed'),
  )
  await key('m')
  await waitFor('muted', async () => (await ruleOf('a'))?.status === 'muted')
  await key('m')
  await waitFor('unmuted', async () => (await ruleOf('a'))?.status === 'active')
  await key('return')
  assert.equal(opened?.sessionId, 's-a', 'enter opens the evidence session')
  await key('j')
  await waitFor('second rule selected', () => setup.captureCharFrame().includes('pushback for b'))
  await key('a')
  await waitFor('accepted', async () => (await ruleOf('b'))?.status === 'active')
  await key('x')
  await waitFor('delete armed', () => setup.captureCharFrame().includes('Press again to delete'))
  assert(await ruleOf('b'), 'one press does not delete')
  await key('j')
  await key('k')
  await key('x')
  assert(await ruleOf('b'), 'moving disarms the delete')
  await key('x')
  await waitFor('deleted', async () => !(await ruleOf('b')))
  await key('l')
  assert.equal(mined, 0, 'one press does not spend model usage')
  await key('l')
  await waitFor('mined', () => mined > 0)
  console.log('corrections view smoke passed')
} finally {
  setup.renderer.destroy()
  await rm(dir, { recursive: true, force: true })
}
process.exit(0)
