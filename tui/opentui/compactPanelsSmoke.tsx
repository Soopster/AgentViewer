/** @jsxImportSource @opentui/react */
import assert from 'node:assert/strict'
import { createRef } from 'react'
import type { ScrollBoxRenderable } from '@opentui/core'
import { DARK_THEME as theme } from '../theme'
import { act, testRender } from './testRender'
import { TaskSidePanel } from './TaskSidePanel'
import { ShortcutHelp } from './shell/ShortcutHelp'

const size = { width: 32, height: 10 }
const todos = ['First', 'Second', 'Third', 'Fourth'].map((content) => ({ id: content, content, status: 'pending', priority: 'medium' }))
const panel = await testRender(<TaskSidePanel {...size} theme={theme} messages={[]} todos={todos} onSelectTask={() => {}} tab="tasks" />, size)
await panel.renderOnce()
const frame = panel.captureCharFrame()
panel.renderer.destroy()
assert.ok(frame.includes('Fourth'), frame)

const agents = await testRender(
  <TaskSidePanel
    {...size}
    theme={theme}
    messages={[
      {
        role: 'assistant',
        uuid: 'a',
        blocks: Array.from({ length: 6 }, (_, i) => ({
          type: 'tool_thread' as const,
          toolUse: { type: 'tool_use' as const, id: String(i), name: 'Agent', input: { description: 'Worker ' + i } },
          result: null,
        })),
      },
    ]}
    onSelectTask={() => {}}
    tab="agents"
  />,
  size,
)
await agents.renderOnce()
const roster = agents.captureCharFrame()
assert.ok(roster.includes('Worker 4') && !roster.includes('Worker 5'), roster)
await act(async () => {
  await agents.mockMouse.scroll(8, 7, 'down')
})
await agents.renderOnce()
const scrolled = agents.captureCharFrame()
agents.renderer.destroy()
assert.ok(scrolled.includes('Worker 5') && scrolled.includes('cycle'), scrolled)

const groups = ['Browse', 'Edit', 'More'].map((title) => ({
  title,
  rows: [
    ['a', 'Inspect'],
    ['b', 'Two'],
  ] as const,
}))
for (const bounds of [size, { width: 18, height: 14 }, { width: 90, height: 30 }]) {
  const scrollRef = createRef<ScrollBoxRenderable>()
  let closed = false
  const help = await testRender(
    <ShortcutHelp
      {...bounds}
      title="Help"
      theme={theme}
      groups={groups}
      scrollRef={scrollRef}
      onClose={() => {
        closed = true
      }}
    />,
    bounds,
  )
  await help.renderOnce()
  const screen = help.captureCharFrame()
  assert.ok(screen.includes('Inspect') && screen.includes('Edit') && screen.includes('Esc'), screen)
  const lines = screen.split('\n')
  const click = async (label: string) => {
    const y = lines.findIndex((line) => line.includes(label))
    assert.ok(y >= 0, screen)
    await act(async () => {
      await help.mockMouse.click(lines[y]!.indexOf(label), y)
    })
    await help.renderOnce()
  }
  if (bounds === size) {
    await click('↓')
    assert.equal(scrollRef.current?.scrollTop, 1)
    await click('↑')
    assert.equal(scrollRef.current?.scrollTop, 0)
    assert.ok(!closed)
  }
  await click('Esc')
  assert.ok(closed)
  help.renderer.destroy()
}
