// Explicit reload requests shared by local Web daemons and TUI processes.
// Reading the marker never imports executable mod code.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
export type ModReloadRequest = { readonly revision: string; readonly developmentDirs: readonly string[] }
export function modReloadPath(): string {
  const plugins = process.env.BRUMBY_PLUGINS_DIR
    ? path.resolve(process.env.BRUMBY_PLUGINS_DIR)
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'brumby', 'plugins')
  return path.join(path.dirname(plugins), 'mods-reload.json')
}
export function readModReloadRequest(): ModReloadRequest {
  try {
    const value = JSON.parse(readFileSync(modReloadPath(), 'utf8'))
    if (
      typeof value?.revision !== 'string' ||
      !/^[a-zA-Z0-9-]{1,80}$/.test(value.revision) ||
      !Array.isArray(value.developmentDirs) ||
      value.developmentDirs.length > 20 ||
      value.developmentDirs.some((dir: unknown) => typeof dir !== 'string' || !path.isAbsolute(dir))
    )
      throw new Error('Invalid reload marker')
    return { revision: value.revision, developmentDirs: value.developmentDirs }
  } catch {
    return { revision: 'initial', developmentDirs: [] }
  }
}
let recent: { at: number; file: string; value: ModReloadRequest } | null = null
/**
 * The marker as read within the last second. Discovery runs on hot paths (once per tool card through
 * plugin behaviours), and a file read each time is a synchronous call on the render thread. Another
 * process's reload is seen at most a second late; this process's own is seen at once.
 */
export function readModReloadRequestRecent(now = Date.now()): ModReloadRequest {
  const file = modReloadPath()
  if (!recent || recent.file !== file || now - recent.at >= 1000) recent = { at: now, file, value: readModReloadRequest() }
  return recent.value
}
export function requestModReload(developmentDirs?: readonly string[]): ModReloadRequest {
  recent = null
  const dirs = developmentDirs ?? readModReloadRequest().developmentDirs
  if (dirs.length > 20) throw new Error('At most 20 development directories may be loaded')
  const value = { revision: randomUUID(), developmentDirs: [...new Set(dirs.map((dir) => path.resolve(dir)))] }
  const file = modReloadPath(),
    temporary = `${file}.${randomUUID()}.tmp`
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  try {
    writeFileSync(temporary, JSON.stringify(value), { mode: 0o600, flag: 'wx' })
    renameSync(temporary, file)
  } finally {
    rmSync(temporary, { force: true })
  }
  return value
}
