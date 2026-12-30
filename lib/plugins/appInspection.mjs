// Shared Node/Bun storage, also consumed by the dependency-free inspection CLI.
import { promises as fs, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import os from 'node:os'
export const INSPECTION_STALE_MS = 15_000
/** An unchanged publication is rewritten only often enough to stay fresh. */
// Leave room for the next hidden-tab heartbeat (12s) before the 15s cutoff.
const HEARTBEAT_MS = 2_000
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
        if (info && Date.now() - info.mtimeMs > PRUNE_AFTER_MS) {
          await fs.rm(file, { force: true }).catch(() => {})
          if (++removed >= PRUNE_BATCH) break
        }
      }
    } catch {
      /* pruning is housekeeping */
    }
  }, 20_000).unref?.()
}
export function inspectionDir() {
  return (
    process.env.BRUMBY_INSPECTION_DIR ||
    path.join(
      process.env.XDG_RUNTIME_DIR || os.tmpdir(),
      `brumby-${typeof process.getuid === 'function' ? process.getuid() : os.userInfo().username}`,
      'inspection',
    )
  )
}
export function writeAppInspection(value) {
  if (!/^(web|tui)-[a-zA-Z0-9-]{1,100}$/.test(value?.app?.instanceId ?? '')) throw new Error('Invalid app instance id')
  const dir = inspectionDir()
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, `${value.app.instanceId}.json`)
  pruneLater(dir)
  const last = written.get(file)
  if (Number.isSafeInteger(value.revision)) {
    if (last) {
      if (last.revision >= value.revision) return
    } else
      try {
        const previous = JSON.parse(readFileSync(file, 'utf8'))
        if (previous.revision >= value.revision) return
      } catch {
        /* first publication */
      }
  }
  const now = Date.now()
  // Hold a fixed-size fingerprint per instance instead of up to 64 full catalogs.
  const body = JSON.stringify({ ...value, revision: undefined })
  const digest = createHash('sha256').update(body).digest('hex')
  if (last && last.digest === digest && now - last.at < HEARTBEAT_MS && existsSync(file)) {
    last.revision = value.revision
    return
  }
  const tmp = `${file}.${process.pid}.tmp`
  const header = JSON.stringify({
    version: 1,
    pid: process.pid,
    daemon: value.app.renderer === 'web' ? { pid: process.pid, port: process.env.PORT ?? null } : null,
    updatedAt: now,
    revision: value.revision,
  })
  // Both objects are nonempty. Reuse the encoded payload for the atomic write.
  writeFileSync(tmp, header.slice(0, -1) + ',' + body.slice(1), { mode: 0o600 })
  renameSync(tmp, file)
  written.set(file, { revision: value.revision, digest, at: now })
  if (written.size > 64) written.delete(written.keys().next().value)
}
export function readAppInspections(instanceId, now = Date.now()) {
  const dir = inspectionDir()
  let names
  try {
    names = instanceId ? [`${instanceId}.json`] : readdirSync(/* turbopackIgnore: true */ dir)
  } catch {
    return []
  }
  return names
    .filter((name) => /^(web|tui)-[a-zA-Z0-9-]{1,100}\.json$/.test(name))
    .flatMap((name) => {
      try {
        const file = path.join(dir, name)
        if (statSync(file).size > 2_000_000) return []
        const value = JSON.parse(readFileSync(file, 'utf8'))
        if (value.version !== 1 || !value.app?.instanceId || !Number.isFinite(value.updatedAt) || (instanceId && value.app.instanceId !== instanceId)) return []
        return [{ ...value, stale: now - value.updatedAt > INSPECTION_STALE_MS }]
      } catch {
        return []
      }
    })
    .sort((a, b) => b.updatedAt - a.updatedAt)
}
