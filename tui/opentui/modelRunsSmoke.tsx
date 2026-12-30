/** @jsxImportSource @opentui/react */
import assert from 'node:assert/strict'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'
import { module } from '../../plugins/model-runs/tui'

const View = module.views['model-runs'] as any
let keys = (_: { name: string }) => false
let ready!: () => void
const loading = new Promise<void>((resolve) => {
  ready = resolve
})
let staged = 0
const accounts = [
  { id: 'codex', label: 'Codex' },
  { id: 'work', label: 'Work' },
]
const run = {
  id: '1',
  started: Date.now(),
  branch: 'main',
  base: '123456789',
  prompt: 'Try this',
  settled: true,
  candidates: accounts.map((a) => ({ account: a.id, model: 'test', status: 'complete', finished: Date.now(), files: 1, path: '/repo/' + a.id })),
}
const services = {
  repository: { cwd: '/repo' },
  'model-runs': async (_: string, request: { action: string; index: number }) => {
    await loading
    if (request.action === 'review') return { review: { diff: '+ changed', files: 1, revision: 'rev' } }
    if (request.action === 'stage') {
      staged++
      return { run: { ...run, staged: request.index } }
    }
    return { board: { accounts, runs: [run] } }
  },
}
const size = { width: 82, height: 22 }
const t = await testRender(
  <View
    {...size}
    services={services}
    placement="overlay"
    theme={DARK_THEME}
    focused
    registerKeys={(handler: typeof keys) => {
      if (handler) keys = handler
    }}
    close={() => {}}
  />,
  size,
)
async function frame(name?: string) {
  await act(async () => {
    if (name) keys({ name })
    else ready()
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  await t.renderOnce()
  return t.captureCharFrame()
}
assert.match(await frame(), /New comparison/)
assert.match(await frame('a'), /run 3 models/)
assert.match(await frame('x'), /run 2 models/)
assert.match(await frame('p'), /finish editing/)
await frame('escape')
assert.match(await frame(']'), /Try this/)
assert.match(await frame('right'), /repo\/work/)
assert.match(await frame('d'), /changed/)
assert.match(await frame('s'), /again to stage/)
assert.equal(staged, 0)
assert.match(await frame('s'), /STAGED/)
assert.equal(staged, 1)
t.renderer.destroy()
console.log('OpenTUI model comparison passed')
process.exit(0)
