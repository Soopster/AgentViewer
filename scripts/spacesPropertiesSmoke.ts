// Two apps that change the workspaces at the same time (`mergeSpacesState`), for any changes.
import assert from 'node:assert/strict'
import * as fc from 'fast-check'
import {
  addSpaceTo,
  addWorkspaceTo,
  closeIn,
  mergeSpacesState,
  moveIn,
  parseSpacesState,
  renameIn,
  serializeSpacesState,
  validSpacesState,
  type SpacesState,
} from '../lib/spaces/state'
import { rule } from './properties'

type Change = { kind: 'space' | 'workspace' | 'rename' | 'move' | 'close'; at: number; name: string; up: boolean }
const change: fc.Arbitrary<Change> = fc.record({
  kind: fc.constantFrom('space', 'workspace', 'rename', 'move', 'close'),
  at: fc.nat(30),
  name: fc.constantFrom('one', 'two', 'three', 'four'),
  up: fc.boolean(),
})
const changes = fc.array(change, { maxLength: 6 })
const idsOf = (state: SpacesState) => state.spaces.flatMap((space) => [space.id, ...space.workspaces.map((workspace) => workspace.id)])
function apply(state: SpacesState, list: Change[], who: string): SpacesState {
  const next = structuredClone(state)
  for (const { kind, at, name, up } of list) {
    const ids = idsOf(next)
    const id = ids[at % (ids.length || 1)] ?? ''
    if (kind === 'space') addSpaceTo(next, `/nowhere/${who}/${name}${at}`, name)
    else if (kind === 'workspace') addWorkspaceTo(next, next.spaces[at % (next.spaces.length || 1)]?.id ?? '', name)
    else if (kind === 'rename') renameIn(next, id, `${who} ${name}`)
    else if (kind === 'move') moveIn(next, id, up ? -1 : 1)
    else closeIn(next, id)
  }
  return next
}
/** Workspaces as the app leaves them: one of them is always the current one. */
const start = changes.map((list) => {
  const state = apply({ version: 1, spaces: [], activeSpaceId: null }, [{ kind: 'space', at: 0, name: 'one', up: true }], 'base')
  state.activeSpaceId = state.spaces[0]!.id
  return apply(state, list, 'base')
})

await rule('the merge can be saved and read back', [start, changes, changes], (base, a, b) => {
  const merged = mergeSpacesState(base, apply(base, a, 'mine'), apply(base, b, 'theirs'))
  assert.ok(validSpacesState(merged), JSON.stringify(merged))
  assert.deepEqual(parseSpacesState(serializeSpacesState(merged)), merged)
})
await rule('what only one side changed is taken over whole', [start, changes], (base, list) => {
  const changed = apply(base, list, 'one')
  changed.activeSpaceId ??= changed.spaces[0]?.id ?? null
  assert.deepEqual(mergeSpacesState(base, changed, base), changed)
  assert.deepEqual(mergeSpacesState(base, base, changed).spaces, changed.spaces)
})
await rule('nothing added is lost, and nothing closed comes back', [start, changes, changes], (base, a, b) => {
  const [mine, theirs] = [apply(base, a, 'mine'), apply(base, b, 'theirs')]
  const merged = new Set(idsOf(mergeSpacesState(base, mine, theirs)))
  const [was, my, their] = [base, mine, theirs].map((state) => new Set(idsOf(state)))
  for (const id of was!) if (!my!.has(id) || !their!.has(id)) assert.ok(!merged.has(id), `${id} came back`)
  for (const space of [...mine.spaces, ...theirs.spaces]) {
    if (was!.has(space.id) && !(my!.has(space.id) && their!.has(space.id))) continue // its space was closed by the other
    for (const id of [space.id, ...space.workspaces.map((workspace) => workspace.id)]) if (!was!.has(id)) assert.ok(merged.has(id), `${id} was lost`)
  }
})
console.log('Workspaces: every rule holds')
