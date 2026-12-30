/** @jsxImportSource @opentui/react */
import assert from 'node:assert/strict'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'
import { module } from '../../plugins/handoff/tui'

const View = module.views['switch-provider'] as any
let keys = (_: { name: string }) => false
let closed = 0
let opened: unknown
let ready!: () => void
const loading = new Promise<void>((resolve) => {
  ready = resolve
})
const services = {
  session: { session: { sessionId: 'a', provider: 'claude' } },
  handoff: {
    switchProvider: async ({ destination }: { destination?: string }) => {
      await loading
      return destination
        ? { opened: { provider: 'codex', providerInstanceId: destination, sessionId: 'b' } }
        : {
            title: 'My project',
            cwd: '/repo',
            chain: ['claude'],
            context: 'Prior discussion',
            providers: [
              { id: 'codex', label: 'Personal' },
              { id: 'work', label: 'Work' },
            ],
          }
    },
  },
  'session-navigation': {
    open: (target: unknown) => {
      opened = target
    },
  },
}
const size = { width: 100, height: 30 }
const t = await testRender(
  <View
    {...size}
    services={services}
    theme={DARK_THEME}
    focused
    registerKeys={(handler: typeof keys) => {
      if (handler) keys = handler
    }}
    close={() => {
      closed++
    }}
  />,
  size,
)
async function frame(name?: string) {
  await act(async () => {
    if (name) keys({ name })
    else ready()
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  await t.renderOnce()
  return t.captureCharFrame()
}
assert.match(await frame(), /Continue with Personal/)
assert.match(await frame('p'), /Prior discussion/)
await frame('p')
assert.match(await frame('down'), /Continue with Work/)
await frame('return')
assert.equal(closed, 1)
assert.equal((opened as any)?.providerInstanceId, 'work')
t.renderer.destroy()
console.log('OpenTUI conversation switch passed')
process.exit(0)
