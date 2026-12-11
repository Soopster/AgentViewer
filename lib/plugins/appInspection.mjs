// Shared Node/Bun storage, also consumed by the dependency-free inspection CLI.
import { promises as fs, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync, statSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
export const INSPECTION_STALE_MS = 15_000
/** An unchanged publication is rewritten only often enough to stay fresh. */
const HEARTBEAT_MS = 8_000
const PRUNE_AFTER_MS = 24 * 60 * 60_000
const PRUNE_BATCH = 2_000
const written = new Map()
let pruned = false
// Every instance leaves a file behind; without this the directory grows forever.
function pruneLater(dir) {
  if (pruned) return
  pruned = true
  setTimeout(async () => {
    try {
      let removed = 0
      for await (const entry of await fs.opendir(dir)) {
        if (!entry.name.endsWith('.json') && !entry.name.endsWith('.tmp')) continue
        const file = path.join(dir, entry.name)
        const info = await fs.stat(file).catch(() => null)
        if (info && Date.now() - info.mtimeMs > PRUNE_AFTER_MS) { await fs.rm(file, { force: true }).catch(() => {}); if (++removed >= PRUNE_BATCH) break }
      }
    } catch { /* pruning is housekeeping */ }
  }, 20_000).unref?.()
}
export function inspectionDir() {
  return process.env.AGENT_VIEWER_INSPECTION_DIR || path.join(process.env.XDG_RUNTIME_DIR || os.tmpdir(), `agent-viewer-${typeof process.getuid === 'function' ? process.getuid() : os.userInfo().username}`, 'inspection')
}
export function writeAppInspection(value) {
  if (!/^(web|tui)-[a-zA-Z0-9-]{1,100}$/.test(value?.app?.instanceId ?? '')) throw new Error('Invalid app instance id')
  const dir = inspectionDir()
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, `${value.app.instanceId}.json`)
  pruneLater(dir)
  const last = written.get(file)
  const body = JSON.stringify({ ...value, revision: undefined })
  if (Number.isSafeInteger(value.revision)) {
    if (last) { if (last.revision >= value.revision) return }
    else try { const previous = JSON.parse(readFileSync(file, 'utf8')); if (previous.revision >= value.revision) return } catch { /* first publication */ }
  }
  const now = Date.now()
  if (last && last.body === body && now - last.at < HEARTBEAT_MS && existsSync(file)) return
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify({ version: 1, pid: process.pid, daemon: value.app.renderer === 'web' ? { pid: process.pid, port: process.env.PORT ?? null } : null, updatedAt: Date.now(), ...value }), { mode: 0o600 })
  renameSync(tmp, file)
  written.set(file, { revision: value.revision, body, at: now })
  if (written.size > 64) written.delete(written.keys().next().value)
}
export function readAppInspections(instanceId, now = Date.now()) {
  const dir = inspectionDir()
  let names
  try { names = readdirSync(/* turbopackIgnore: true */ dir) } catch { return [] }
  return names.filter(name => /^(web|tui)-[a-zA-Z0-9-]{1,100}\.json$/.test(name)).flatMap(name => {
    try {
      const file = path.join(dir, name)
      if (statSync(file).size > 2_000_000) return []
      const value = JSON.parse(readFileSync(file, 'utf8'))
      if (value.version !== 1 || !value.app?.instanceId || !Number.isFinite(value.updatedAt) || (instanceId && value.app.instanceId !== instanceId)) return []
      return [{ ...value, stale: now - value.updatedAt > INSPECTION_STALE_MS }]
    } catch { return [] }
  }).sort((a, b) => b.updatedAt - a.updatedAt)
}
