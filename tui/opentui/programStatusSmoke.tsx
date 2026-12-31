/** @jsxImportSource @opentui/react */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import type { ProgramStatus } from '@opentui/core'
import type { PendingPermission } from '../../lib/permissions'
import type { RunningSessionRef } from '../../lib/types'
import { createCell } from './cell'
import { act, testRender } from './testRender'
import { useProgramStatus } from './programStatus'

const reports: ProgramStatus[] = []
const terminal = Object.assign(new EventEmitter(), {
  capabilities: { program_status: false },
  setProgramStatus(status: ProgramStatus) {
    reports.push(status)
    return true
  },
})
const running = createCell<RunningSessionRef[]>([])
const asks = createCell(new Map<string, PendingPermission[]>())
function Fixture() {
  useProgramStatus(terminal, running, asks, true)
  return null
}
const setup = await testRender(<Fixture />, { width: 20, height: 5 })
await act(async () => {
  running.set([{ sessionId: 'private', provider: 'codex' }])
})
assert.deepEqual(reports, [])
terminal.capabilities.program_status = true
terminal.emit('capabilities')
terminal.emit('capabilities')
await act(async () => {
  asks.set(new Map([['private', [{ id: '1', title: 'private prompt' }]]]))
})
await act(async () => {
  running.set([])
})
await act(async () => {
  asks.set(new Map([['private', [{ id: '2', title: 'private', questions: [{ question: 'secret', options: [], multiSelect: false }] }]]]))
})
await act(async () => {
  asks.set(new Map())
})
await act(async () => setup.renderer.destroy())
assert.deepEqual(reports, [
  { state: 'working', app: 'brumby' },
  { state: 'blocked', kind: 'permission', app: 'brumby' },
  { state: 'blocked', kind: 'question', app: 'brumby' },
  { state: 'idle', app: 'brumby' },
  { state: 'clear' },
])
assert.equal(terminal.listenerCount('capabilities'), 0)
