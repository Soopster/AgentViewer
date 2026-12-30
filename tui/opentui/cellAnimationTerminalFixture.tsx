/** @jsxImportSource @opentui/react */
// Run by cellAnimationTerminalSmoke.ts in a real terminal: a marker steps, then goes away.
import { createCliRenderer } from '@opentui/core'
import { createRoot } from '@opentui/react'
import { useState } from 'react'
import { AnimatedCells, CellHost } from './app/cellAnimation'

const FRAMES = ['A', 'B', 'C', 'D'].map((text) => ({ text, fg: '#ff8800' }))
const renderer = await createCliRenderer({ exitOnCtrlC: false })
let stop = () => {}
function Fixture() {
  const [moving, setMoving] = useState(true)
  stop = () => setMoving(false)
  return (
    <box flexDirection="column">
      <CellHost>
        <text fg="#ff8800">A marker</text>
        {moving ? <AnimatedCells frames={FRAMES} periodMs={120} active /> : null}
      </CellHost>
      <text>{moving ? 'moving' : 'stopped'}</text>
    </box>
  )
}
createRoot(renderer).render(<Fixture />)
setTimeout(() => stop(), Number(process.env.STOP_AFTER_MS))
setTimeout(
  () => {
    renderer.destroy()
    process.exit(0)
  },
  Number(process.env.STOP_AFTER_MS) + 700,
)
