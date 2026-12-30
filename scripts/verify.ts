// `bun run verify`: what to run after a change. Every static check at once, then the smokes the change can reach, nearest first.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const CHECKS = [['check'], ['tui:check'], ['lint'], ['knip'], ['fmt', '--check']]

function run(args: string[], show: boolean) {
  return new Promise<{ ok: boolean; output: string }>((resolve) => {
    const child = spawn(process.execPath, args, { cwd: root, stdio: show ? 'inherit' : ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout?.on('data', (chunk) => (output += chunk))
    child.stderr?.on('data', (chunk) => (output += chunk))
    child.once('error', (error) => resolve({ ok: false, output: error.message }))
    child.once('close', (code) => resolve({ ok: code === 0, output }))
  })
}

const checked = await Promise.all(
  CHECKS.map(async (args) => {
    const { ok, output } = await run(args[0] === 'fmt' ? args : ['run', ...args], false)
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${args.join(' ')}${ok ? '' : `\n${output.trimEnd()}\n`}`)
    return ok
  }),
)
const smokes = await run(['scripts/smokes.ts', '--changed', ...process.argv.slice(2)], true)
process.exit(checked.every(Boolean) && smokes.ok ? 0 : 1)
