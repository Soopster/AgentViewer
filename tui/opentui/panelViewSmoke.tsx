/** @jsxImportSource @opentui/react */
// The list panel: reading a row, a confirmed row action, and typed input.
import assert from 'node:assert/strict'
import { useState } from 'react'
import type { PanelActRequest, PanelDocument } from '../../lib/panels/types'
import { getThemePalette } from '../theme'
import { PanelView } from './shell/PanelView'
import type { TuiPluginViewProps } from './shell/pluginTypes'
import { act, testRender } from './testRender'

const acted: PanelActRequest[] = []
const document: PanelDocument = {
  title: 'Imported chats',
  note: '1 conversation',
  rows: [{ id: 'r1', label: 'Pasta', detail: 'claude-ai', body: 'Boil it briefly.' }],
  actions: [
    { id: 'import', key: 'i', label: 'Import', input: 'Path' },
    { id: 'delete', key: 'd', label: 'Remove', row: true, confirm: 'Remove it?' },
  ],
}
const services = {
  panels: {
    read: async () => document,
    act: async (request: PanelActRequest) => {
      acted.push(request)
      return 'done'
    },
  },
}
let handle: ((key: never) => boolean) | null = null

function Harness() {
  const [props] = useState(
    () =>
      ({
        theme: getThemePalette('dark'),
        accent: '#ffffff',
        width: 100,
        height: 24,
        placement: 'overlay',
        services,
        close: () => {},
        registerKeys: (next: typeof handle) => {
          handle = next
        },
      }) as unknown as TuiPluginViewProps,
  )
  return <PanelView {...props} panel="chat-import" />
}

const setup = await testRender(<Harness />, { width: 100, height: 24 })
const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  await setup.renderOnce()
}
const press = async (name: string, sequence = name) => {
  await act(async () => {
    handle?.({ name, sequence } as never)
  })
  await settle()
}

await settle()
assert.match(setup.captureCharFrame(), /Pasta/)
await press('return', '\r')
assert.match(setup.captureCharFrame(), /Boil it briefly/)
await press('escape')
await press('d')
assert.equal(acted.length, 0, 'a destructive action takes two presses')
await press('d')
assert.equal(acted[0].action, 'delete')
assert.equal(acted[0].id, 'r1')
await press('i')
for (const letter of 'q.json') await press(letter)
await press('return', '\r')
assert.equal(acted[1].value, 'q.json', 'letters are typed, not run as keys')
console.log('Panel view smoke: PASS')
process.exit(0)
