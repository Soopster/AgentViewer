// Work over every session, done for the web server by a process of its own.
//
// Reading every session is seconds of work and hundreds of megabytes, and starts each provider's
// server. In the web server that held up every other request, and the memory stayed with it.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { appRoot } from './appRoot'
import { TUI_ALLOCATOR_ENV } from './tuiAllocatorEnv.mjs'

/** Only the web server answers other people's requests on the thread this work would take. */
export const worksInOwnProcess = () => process.env.NEXT_RUNTIME === 'nodejs'

/**
 * Runs `brumby report <args>` and hands over each JSON line it prints. True once it has run;
 * false where it could not, and the caller does the work itself.
 */
export function runReportProcess(args: string[], onLine: (value: Record<string, unknown>) => void): Promise<boolean> {
  // `bun run dev` starts Next itself, in the checkout.
  const entry = process.env.BRUMBY_BIN || join(/* turbopackIgnore: true */ appRoot(), 'bin', 'brumby.mjs')
  if (!existsSync(/* turbopackIgnore: true */ entry)) return Promise.resolve(false)
  return new Promise((resolve) => {
    const env: NodeJS.ProcessEnv = { ...process.env, ...TUI_ALLOCATOR_ENV }
    delete env.NEXT_RUNTIME
    delete env.NODE_OPTIONS
    const child = spawn(process.execPath, [entry, 'report', ...args], { env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    // Nobody waits on it as they do on a page.
    try {
      if (child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL)
    } catch {
      /* not allowed here */
    }
    let rest = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      const lines = (rest + chunk).split('\n')
      rest = lines.pop()!
      for (const line of lines) {
        let value: unknown
        try {
          value = JSON.parse(line)
        } catch {
          continue
        }
        if (value && typeof value === 'object') onLine(value as Record<string, unknown>)
      }
    })
    child.once('error', () => resolve(false))
    child.once('close', (code) => resolve(code === 0))
  })
}
