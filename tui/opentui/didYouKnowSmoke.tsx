/** @jsxImportSource @opentui/react */
import assert from 'node:assert/strict'
import { useState } from 'react'
import { FactsRefreshError, factsKey, type FactsTarget } from '../../lib/didYouKnow/model'
import type { PluginSessionNavigation } from '../../lib/plugins/bookmarks'
import { applyPluginSettings, readPluginSettings, withPluginEnabled } from '../../lib/plugins/enablement'
import { DARK_THEME } from '../theme'
import { DETACH_BUTTON_ID } from './shell/overlayDetach'
import { PluginSurfaceHost, type PluginSurfaceHostProps } from './shell/PluginSurfaceHost'
import { act, testRender } from './testRender'

const bunTestSpecifier = 'bun:test'
const { mock } = (await import(bunTestSpecifier)) as { mock: { module(specifier: string, factory: () => unknown): void } }
const calls: Array<{ target: FactsTarget; force: boolean }> = []
let fail = false
mock.module('../../lib/didYouKnow/server', () => ({
  refreshProjectFacts: async (target: FactsTarget, force: boolean) => {
    calls.push({ target, force })
    if (fail) throw new FactsRefreshError('claude-auth')
    return {
      updatedAt: 1,
      facts: [
        {
          title: `Fact for ${target.providerInstanceId}`,
          fact: 'A worker handles the project index.',
          sources: [{ messageId: 'reply', quote: 'A dedicated worker owns the index.' }],
        },
      ],
    }
  },
}))

const target: FactsTarget = { provider: 'codex', providerInstanceId: 'work', sessionId: 'shared' }
const opened: Array<Parameters<PluginSessionNavigation['open']>> = []
const navigation: PluginSessionNavigation = { open: (...args) => opened.push(args) }
let switchInstance: (id: string) => void
let showPopover: () => void
let closed = 0
let detached = 0
let handle: Parameters<PluginSurfaceHostProps['onKeyHandlerReady']>[0]
const captureKeys: PluginSurfaceHostProps['onKeyHandlerReady'] = (next) => {
  handle = next
}

function Harness() {
  const [instance, setInstance] = useState(target.providerInstanceId)
  const [overlay, setOverlay] = useState(false)
  switchInstance = setInstance
  showPopover = () => setOverlay(true)
  const session = { ...target, providerInstanceId: instance }
  return (
    <PluginSurfaceHost
      surfaceId="did-you-know"
      placement={overlay ? 'overlay' : 'panel'}
      session={session}
      sessionKey={factsKey(session)}
      width={54}
      height={18}
      focused
      theme={DARK_THEME}
      provided={{ 'session-navigation': navigation }}
      onKeyHandlerReady={captureKeys}
      onClose={() => {
        closed++
        setOverlay(false)
      }}
      onDetach={() => {
        detached++
      }}
    />
  )
}

const settings = readPluginSettings()
applyPluginSettings(withPluginEnabled(settings, 'did-you-know', true))
const setup = await testRender(<Harness />, { width: 54, height: 18 })
const key = (name: string) =>
  act(async () => {
    handle({ name, sequence: name, ctrl: false, shift: false })
  })
async function waitFor(text: string) {
  for (let i = 0; i < 80; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
      await setup.flush()
    })
    if (setup.captureCharFrame().includes(text)) return
  }
  assert.fail(`Missing ${text}:\n${setup.captureCharFrame()}`)
}

try {
  await waitFor('Fact for work')
  await key('1')
  assert.deepEqual(opened, [[target, 'reply']])
  fail = true
  await key('r')
  await waitFor('Run claude auth login')
  assert(setup.captureCharFrame().includes('Fact for work'))
  assert.equal(calls.at(-1)?.force, true)
  fail = false
  await act(async () => switchInstance('personal'))
  await waitFor('Fact for personal')
  assert(!setup.captureCharFrame().includes('Fact for work'))
  await act(async () => showPopover())
  await waitFor('⧉ window')
  const detach = setup.renderer.root.findDescendantById(DETACH_BUTTON_ID)
  assert(detach)
  const popover = setup.captureCharFrame()
  assert.match(popover.split('\n')[detach.y]!, /[┌┏╭].*Did you know\?.*⧉ window.*[┐┓╮]/, popover)
  await act(async () => {
    await setup.mockMouse.click(detach.x + 1, detach.y)
    await setup.flush()
  })
  assert.equal(detached, 1)
  await key('escape')
  assert.equal(closed, 1)
  await act(async () => showPopover())
  await waitFor('Fact for personal')
  await key('1')
  assert.equal(closed, 2)
  assert.deepEqual(opened.at(-1), [{ ...target, providerInstanceId: 'personal' }, 'reply'])
  await act(async () => applyPluginSettings(withPluginEnabled(settings, 'did-you-know', false)))
  await waitFor('is turned off.')
  assert(!setup.captureCharFrame().includes('Fact for personal'))
  console.log('Did you know OpenTUI host: panel, popover, window control, qualified source, refresh, selection and disable passed')
} finally {
  await act(async () => setup.renderer.destroy())
  applyPluginSettings(settings)
}
process.exit(0)
