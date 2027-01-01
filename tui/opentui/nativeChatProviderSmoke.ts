import assert from 'node:assert/strict'
import { act, testRender } from './testRender'
import { chooseChatProvider } from './nativeChatProvider'

const setup = await testRender(null, {
  width: 52,
  height: 18,
  screenMode: 'split-footer',
  footerHeight: 5,
  externalOutputMode: 'capture-stdout',
  consoleMode: 'disabled',
  exitOnCtrlC: false,
})
const { renderer, mockInput } = setup
let reads = 0
const service = {
  async readTuiProvider() {
    reads++
    return 'codex' as const
  },
  async readTuiProviderInstances() {
    return { selected: 'team', choices: [{ provider: 'codex' as const, providerInstanceId: 'team', label: 'Team' }] }
  },
}
const draw = async () => {
  await act(async () => {
    await Promise.resolve()
  })
  await setup.renderOnce()
}
try {
  assert.deepEqual(await chooseChatProvider(renderer, { provider: 'pi' }, service), { provider: 'pi' })
  assert.equal(reads, 0)
  const choice = chooseChatProvider(renderer, {}, service)
  await draw()
  const frame = setup.captureCharFrame()
  assert.match(frame, /Choose a provider/)
  assert.match(frame, /▶ Codex · Team/)
  assert.doesNotMatch(frame, /Ask |All providers/)
  mockInput.pressArrow('up')
  await draw()
  assert.match(setup.captureCharFrame(), /▶ Codex +\n/)
  mockInput.pressEnter()
  assert.deepEqual(await choice, { provider: 'codex' })
  await draw()
  assert.doesNotMatch(setup.captureCharFrame(), /Choose a provider/)
  assert.equal(renderer.footerHeight, 5)
  const account = chooseChatProvider(renderer, { providerInstanceId: 'team' }, service)
  await draw()
  mockInput.pressEnter()
  assert.deepEqual(await account, { provider: 'codex', providerInstanceId: 'team' })
  const cancel = chooseChatProvider(
    renderer,
    {},
    {
      ...service,
      async readTuiProvider() {
        return 'all' as const
      },
    },
  )
  await draw()
  setup.resize(30, 8)
  await draw()
  assert.match(setup.captureCharFrame(), /Choose a provider/)
  mockInput.pressEscape()
  assert.equal(await cancel, undefined)
  assert.equal(setup.externalOutput.take().length, 0)
} finally {
  await act(async () => {
    renderer.destroy()
  })
}
