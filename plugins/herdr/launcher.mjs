import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, constants, existsSync, realpathSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path'

try {
  const [mode, view] = process.argv.slice(2)
  const socket = process.env.HERDR_SOCKET_PATH
  if (!socket || !isAbsolute(socket)) throw new Error('Open this action from a local Herdr TUI session.')

  if (mode === 'open' && ['overview', 'conversation', 'team'].includes(view)) {
    const herdr = process.env.HERDR_BIN_PATH || 'herdr'
    const context = JSON.parse(process.env.HERDR_PLUGIN_CONTEXT_JSON || '{}')
    const paneId = context.focused_pane_id
    let terminal = ''
    if (paneId) {
      const output = execFileSync(herdr, ['pane', 'get', paneId], { encoding: 'utf8', timeout: 3500, maxBuffer: 128 * 1024 })
      const result = JSON.parse(output)
      const pane = (result.result ?? result).pane
      if (pane?.pane_id !== paneId || typeof pane.terminal_id !== 'string') throw new Error('The invoking pane is unavailable.')
      terminal = pane.terminal_id
    } else if (view !== 'overview') {
      throw new Error('Focus an agent pane first.')
    }
    const endpoint = createHash('sha256').update(socket).digest('hex').slice(0, 24)
    const intent = JSON.stringify({ endpoint, pane: paneId ?? '', terminal, view })
    execFileSync(herdr, ['plugin', 'pane', 'open', '--plugin', 'brumby.herdr', '--entrypoint', 'brumby', '--env', `BRUMBY_HERDR_INTENT=${intent}`], {
      stdio: 'inherit',
      timeout: 5000,
    })
  } else if (mode === 'view') {
    const executable = (process.env.PATH ?? '')
      .split(delimiter)
      .map((directory) => resolve(directory, 'brumby'))
      .find((candidate) => {
        try {
          accessSync(candidate, constants.X_OK)
          return true
        } catch {
          return false
        }
      })
    if (!executable) throw new Error('Put the brumby executable on Herdr’s PATH, then reopen this pane.')
    const packageRoot = dirname(dirname(realpathSync(executable)))
    const cwd = process.env.BRUMBY_HERDR_ROOT || (existsSync(join(packageRoot, 'tui', 'opentui', 'main.tsx')) ? packageRoot : undefined)
    if (!cwd) throw new Error('Set BRUMBY_HERDR_ROOT to the Brumby installation directory.')
    const env = { ...process.env, BRUMBY_START_COMMAND: 'herdr' }
    delete env.BRUMBY_ATTACH
    const child = spawn(executable, ['--daemon'], { cwd, stdio: 'inherit', env })
    child.once('error', (error) => {
      console.error(error.code === 'ENOENT' ? 'Put the brumby executable on Herdr’s PATH, then reopen this pane.' : error.message)
      process.exitCode = 1
    })
    child.once('exit', (code, signal) => {
      process.exitCode = code ?? (signal ? 1 : 0)
    })
  } else {
    throw new Error('Open Brumby through the Herdr plugin actions.')
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
