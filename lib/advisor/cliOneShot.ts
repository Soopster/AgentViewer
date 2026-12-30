// A one-turn, tool-less call through a provider's own CLI, for advisors that have no in-process one-shot (Pi, Copilot).
// The prompt goes on stdin (never argv: it holds a transcript), the CLI runs in an empty scratch directory so there is
// nothing for it to read, and the answer is its plain output. Anything the CLI persists about the call is removed.
import { killProcessTree } from '../processTree.mjs'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'

const MAX_OUTPUT_CHARS = 200_000
const DEADLINE_MS = 170_000

export class CliUnavailableError extends Error {}

type Run = { command: string; args: string[]; env?: NodeJS.ProcessEnv }

async function runInScratch(run: Run, prompt: string, signal: AbortSignal, cleanup?: (scratch: string) => Promise<void>): Promise<string> {
  const scratch = await realpath(await mkdtemp(path.join(tmpdir(), 'brumby-advisor-')))
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = spawn(run.command, run.args, { cwd: scratch, env: { ...process.env, ...run.env }, stdio: ['pipe', 'pipe', 'pipe'], detached: true })
      let out = '',
        err = '',
        settled = false
      const kill = () => killProcessTree(child, 'SIGKILL')
      const finish = (action: () => void) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        signal.removeEventListener('abort', onAbort)
        kill()
        action()
      }
      const onAbort = () => finish(() => reject(new Error('The advisor call was cancelled.')))
      const timer = setTimeout(() => finish(() => reject(new Error(`${run.command} did not answer within ${DEADLINE_MS / 1000}s.`))), DEADLINE_MS)
      if (signal.aborted) return onAbort()
      signal.addEventListener('abort', onAbort, { once: true })
      child.stdout.on('data', (chunk) => {
        if (out.length < MAX_OUTPUT_CHARS) out += chunk
      })
      child.stderr.on('data', (chunk) => {
        if (err.length < 4_000) err += chunk
      })
      child.on('error', (error) =>
        finish(() =>
          reject((error as NodeJS.ErrnoException).code === 'ENOENT' ? new CliUnavailableError(`${run.command} is not installed or not on PATH.`) : error),
        ),
      )
      child.on('close', (code) =>
        finish(() =>
          code === 0 && out.trim()
            ? resolve(out.trim())
            : reject(new Error(`${run.command} exited ${code}${err.trim() ? `: ${err.trim().slice(-300)}` : ' with no answer'}`)),
        ),
      )
      child.stdin.on('error', () => {})
      child.stdin.end(prompt)
    })
  } finally {
    await cleanup?.(scratch).catch(() => {})
    await rm(scratch, { recursive: true, force: true }).catch(() => {})
  }
}

const EFFORTS = new Set(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

/** Pi: `--print --no-session --no-tools` leaves no session and offers the model nothing to call. */
export const runPiOneShot = (input: { prompt: string; model?: string; effort?: string; signal: AbortSignal }) =>
  runInScratch(
    {
      command: 'pi',
      args: [
        '--print',
        '--no-session',
        '--no-tools',
        ...(input.model ? ['--model', input.model] : []),
        ...(input.effort && EFFORTS.has(input.effort) ? ['--thinking', input.effort] : []),
      ],
    },
    input.prompt,
    input.signal,
  )

/** Copilot persists every call as a session keyed by its directory; the ones this call made are found by that directory and removed. */
export async function removeCopilotSessionsIn(scratch: string, home = path.join(homedir(), '.copilot')): Promise<number> {
  const root = path.join(home, 'session-state')
  let removed = 0
  for (const id of await readdir(root).catch(() => [] as string[])) {
    const meta = await readFile(path.join(root, id, 'workspace.yaml'), 'utf8').catch(() => '')
    const cwd = /^cwd:\s*(.+)$/m
      .exec(meta)?.[1]
      ?.trim()
      .replace(/^['"]|['"]$/g, '')
    // Exact match on the scratch directory this call created: no other session can be this one.
    if (cwd === scratch && /^[\w-]+$/.test(id)) {
      await rm(path.join(root, id), { recursive: true, force: true })
      removed++
    }
  }
  return removed
}

export const runCopilotOneShot = (input: { prompt: string; model?: string; signal: AbortSignal }) =>
  runInScratch(
    {
      command: 'copilot',
      args: [
        '-s',
        '--no-ask-user',
        '--no-custom-instructions',
        '--disable-builtin-mcps',
        '--deny-tool',
        'shell',
        '--deny-tool',
        'write',
        '--deny-tool',
        'url',
        ...(input.model ? ['--model', input.model] : []),
      ],
    },
    input.prompt,
    input.signal,
    (scratch) => removeCopilotSessionsIn(scratch).then(() => {}),
  )
