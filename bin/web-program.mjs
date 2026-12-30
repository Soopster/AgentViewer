// The production web server as one compiled program (scripts/buildWebProgram.ts), where the build made one.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

export const WEB_PROGRAM = `brumby-web${process.platform === 'win32' ? '.exe' : ''}`
/** The desktop app's: the same without Bun, which its terminal app's program has. src-tauri/src/lib.rs starts it. */
export const DESKTOP_WEB = 'brumby-web.aot'
/** Beside it: the engine settings its own Bun was tried with. src-tauri/src/lib.rs reads it too. */
export const WEB_PROGRAM_SETTINGS = 'brumby-web.json'

/** The program in a standalone build and its engine settings, or null: then run its server.js. */
export function webProgram(standalone, env = process.env) {
  const command = path.join(standalone, WEB_PROGRAM)
  if (env.BRUMBY_WEB_PROGRAM === '0' || !existsSync(command)) return null
  try {
    return { command, engine: JSON.parse(readFileSync(path.join(standalone, WEB_PROGRAM_SETTINGS), 'utf8')) }
  } catch {
    return null
  }
}
