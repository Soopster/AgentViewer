// An image reaches the terminal as long escape sequences from the renderer's own writer. A title
// written past the renderer can land inside one: the terminal drops the image and prints the
// rest of its data as text over the screen. Only the bytes the terminal gets can show that.
import assert from 'node:assert/strict'
import path from 'node:path'
import { PTY_SUPPORTED, spawnPty } from '../../lib/ptyBridge'

if (!PTY_SUPPORTED) {
  console.log('Terminal title image smoke skipped: no PTY here')
  process.exit(0)
}

const { TMUX: _tmux, ...env } = process.env
const child = spawnPty({
  exec: process.execPath,
  args: [path.join(import.meta.dirname, 'terminalTitleImageFixture.tsx')],
  cols: 100,
  rows: 40,
  cwd: process.cwd(),
  env: { ...env, TERM: 'xterm-kitty', COLORTERM: 'truecolor' },
})
const chunks: Buffer[] = []
child.stdout!.on('data', (chunk: Buffer) => chunks.push(chunk))
const timeout = setTimeout(() => child.kill('SIGKILL'), 30_000)
await new Promise((resolve) => child.once('exit', resolve))
clearTimeout(timeout)

const output = Buffer.concat(chunks).toString('latin1')
const sequences = output.split('\x1b_G').slice(1)
const bytes = sequences.reduce((sum, part) => sum + part.length, 0)
const broken = sequences.filter((part) => part[part.indexOf('\x1b') + 1] !== '\\').length
const titles = output.split('\x1b]2;title ').length - 1
assert.ok(bytes > 1_000_000, `images were sent (${sequences.length} sequences, ${bytes} bytes)`)
assert.ok(titles > 50, `the title changed meanwhile (${titles})`)
assert.equal(broken, 0, `${broken} of ${sequences.length} image sequences were cut by a title`)
console.log(`Terminal title image smoke passed (${sequences.length} image sequences, ${titles} titles, none cut)`)
process.exit(0)
