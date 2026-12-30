// A step is written past the renderer, which then sends only what differs from its own record of the
// screen. A marker that stops on the look the renderer last drew must still be put back, and only
// the terminal's own screen shows whether it was: the renderer's buffers are right either way.
import assert from 'node:assert/strict'
import path from 'node:path'
import { WasmBridge } from '@wterm/core'
import { PTY_SUPPORTED, spawnPty } from '../../lib/ptyBridge'

if (!PTY_SUPPORTED) {
  console.log('Cell animation terminal smoke skipped: no PTY here')
  process.exit(0)
}

const COLUMNS = 40
async function runUntil(stopAfterMs: number): Promise<{ final: string; seen: Set<string> }> {
  const term = await WasmBridge.load()
  term.init(COLUMNS, 10)
  const row = (index: number) =>
    Array.from({ length: COLUMNS }, (_, column) => String.fromCodePoint(term.getCell(index, column).char || 32))
      .join('')
      .trimEnd()
  const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', STOP_AFTER_MS: String(stopAfterMs) }
  const child = spawnPty({
    exec: process.execPath,
    args: [path.join(import.meta.dirname, 'cellAnimationTerminalFixture.tsx')],
    cols: COLUMNS,
    rows: 10,
    cwd: process.cwd(),
    env,
  })
  const seen = new Set<string>()
  let final = ''
  child.stdout!.on('data', (chunk: Buffer) => {
    term.writeRaw(chunk)
    const answer = term.getResponse()
    if (answer) child.stdin?.write(answer)
    if (row(1) === 'moving') seen.add(row(0))
    if (row(1) === 'stopped') final = row(0)
  })
  const timeout = setTimeout(() => child.kill('SIGKILL'), 20_000)
  await new Promise((resolve) => child.once('exit', resolve))
  clearTimeout(timeout)
  return { final, seen }
}

// Stopped at different points of the cycle, so some stop where the renderer's record already agrees.
const runs = await Promise.all([1200, 1320, 1440, 1560, 1680].map(runUntil))
for (const { final, seen } of runs) {
  assert.ok(seen.size >= 3, `the terminal shows it moving: ${[...seen]}`)
  assert.equal(final, 'A marker', 'a stopped marker was left on the screen')
}
console.log('Cell animation terminal smoke passed (a stopped marker is put back)')
process.exit(0)
