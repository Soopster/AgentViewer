/** @jsxImportSource @opentui/react */
// The Beads panel over a real board in memory: the four views, claiming by key,
// a typed new issue and a two-press dispatch.
import assert from 'node:assert/strict'
import { useState } from 'react'
import { act, testRender } from './testRender'
import { DARK_THEME } from '../theme'
import { module } from '../../plugins/beads/tui'
import { applyBeadOperation, type BeadOperation } from '../../lib/beads/operations'
import { BUILTIN_FORMULAS } from '../../lib/beads/formulas'
import type { BeadBoard } from '../../lib/beads/model'

const board: BeadBoard = { version: 1, prefix: 'bd', issues: [], events: [] }
const apply = (operation: BeadOperation) => applyBeadOperation(board, operation, { by: 'you', now: Date.now(), formulas: BUILTIN_FORMULAS })
const poured = apply({ type: 'pour', formula: 'feature', vars: { name: 'search' } }).ids!
const root = poured[0]!
const snapshot = () => structuredClone({ repoRoot: '/p', exists: true, board, formulas: [...BUILTIN_FORMULAS], problems: [] })
const dispatched: string[] = []
const services = {
  repository: { cwd: '/p', sessionId: null },
  beads: {
    read: async () => snapshot(),
    apply: async (_cwd: string, operation: BeadOperation) => {
      const result = apply(operation)
      return { ...snapshot(), result }
    },
    dispatch: async (_cwd: string, id: string) => {
      dispatched.push(id)
      return { ...snapshot(), result: { message: 'started' }, session: { sessionId: 's', provider: 'claude' } }
    },
    coordinate: async () => {
      throw new Error('no')
    },
    distill: async (_cwd: string, id: string, name: string) => ({ ...snapshot(), result: { id, message: `saved ${name}` } }),
    checkGates: async () => ({ ...snapshot(), result: { message: 'none' } }),
  },
}
let saved: Record<string, unknown> = {}
const selected = () => saved.selected as string | undefined
let keys: (key: any) => boolean | void = () => false
const View = module.views.beads as any
const size = { width: 130, height: 34 }
function Host() {
  const values = useState<Record<string, unknown>>({})
  saved = values[0]
  const scoped = <T,>(name: string, initial: T): [T, (next: T) => void] => [
    (name in values[0] ? values[0][name] : initial) as T,
    (next) => values[1]((previous) => ({ ...previous, [name]: next })),
  ]
  return (
    <View
      services={services}
      theme={DARK_THEME}
      width={size.width}
      height={size.height}
      focused
      placement="window"
      zIndex={1}
      registerKeys={(handler: any) => {
        if (handler) keys = handler
      }}
      setCapture={() => {}}
      close={() => {}}
      useState={scoped}
    />
  )
}
const t = await testRender(<Host />, size)
const settle = async (ms = 80) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    await t.flush?.()
  })
  await t.renderOnce()
}
const press = async (name: string, sequence = name, shift = false) => {
  await act(async () => {
    keys({ name, sequence, ctrl: false, shift, meta: false })
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  await settle(30)
}
const screen = () => t.captureCharFrame()

await settle(150)
assert(screen().includes('Ready 1') && screen().includes('Blocked') && screen().includes('Design search'), `board\n${screen()}`)
await press('c')
assert(screen().includes('claimed') && screen().includes('In progress 1'), `claim\n${screen()}`)
await press('2')
assert(screen().includes('4 waves') && screen().includes('▶') && screen().includes('critical path'), `graph\n${screen()}`)
await press('3')
assert(screen().includes(`${root} feature: search`) && screen().includes('0/5'), `epics\n${screen()}`)
await press('4')
assert(screen().includes('Burn-up') && screen().includes('you claimed'), `timeline\n${screen()}`)
await press('1')
await press('n')
await act(async () => {
  await t.mockInput.typeText('Fix crash !0 type:bug')
})
await settle()
await press('return')
await settle(100)
const made = board.issues.find((bead) => bead.title === 'Fix crash')
assert(made && made.priority === 0 && made.type === 'bug', `quick add\n${screen()}`)
await press('d')
assert.equal(dispatched.length, 0)
assert(screen().includes('d again'))
await press('d')
await settle(80)
assert.deepEqual(dispatched, [made.id])
// Editing, removing a blocker, and a draft handed over by a command.
await press('e', 'e')
await act(async () => {
  await t.mockInput.typeText(' now')
})
await settle()
await press('return')
await settle(100)
assert(
  board.issues.some((bead) => bead.title.endsWith(' now')),
  `title edit: the cursor starts after the text\n${screen()}`,
)
const blocked = board.issues.find((bead) => bead.title === 'Build search')!
await press('3')
for (let at = 0; at < 20 && selected() !== blocked.id; at++) await press(at < 10 ? 'j' : 'k')
assert.equal(selected(), blocked.id)
const held = blocked.deps.length
await press('b', 'B', true)
await settle(40)
await press('return')
await settle(100)
assert.equal(blocked.deps.length, held - 1, `remove blocker\n${screen()}`)
const { seedBead } = await import('../../plugins/beads/seed')
await act(async () => {
  seedBead({ title: 'From a reply', description: 'Whole reply', session: { provider: 'claude', sessionId: 's' } })
})
await settle(80)
assert(screen().includes('description from the reply'), `seed\n${screen()}`)
await press('return')
await settle(100)
const drafted = board.issues.find((bead) => bead.title === 'From a reply')
assert(drafted && drafted.description === 'Whole reply' && drafted.sessions[0]?.sessionId === 's', `seeded issue\n${screen()}`)
// Narrow: moving keeps the list, Enter reads the issue (on the board too), Esc returns.
size.width = 70
await act(async () => {
  t.resize(size.width, size.height)
})
await press('1')
await press('j')
assert(screen().includes('(h/l)'), `narrow board\n${screen()}`)
await press('return')
assert(!screen().includes('(h/l)') && screen().includes('b blocker'), `narrow detail\n${screen()}`)
await press('escape')
assert(screen().includes('(h/l)'), `narrow back\n${screen()}`)
await press('3')
await press('j')
assert(screen().includes('0/'), `moving in a narrow list does not open details\n${screen()}`)
console.log('beadsViewSmoke: ok')
process.exit(0)
