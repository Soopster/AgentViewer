// Labels and launcher parent links a script puts on a session. Plain JS: the
// session CLI runs under node and shares this with the reports.
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const directory = () => process.env.BRUMBY_ARCHIVE_DIR || path.join(homedir(), '.brumby', 'archive')
const file = () => path.join(directory(), 'annotations.json')

export function readAnnotations() {
  try {
    return JSON.parse(readFileSync(file(), 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
}

function update(sessionId, change) {
  mkdirSync(directory(), { recursive: true })
  const lock = `${file()}.lock`
  for (let tries = 0; ; tries += 1) {
    try {
      mkdirSync(lock)
      break
    } catch (error) {
      if (error.code !== 'EEXIST' || tries > 200) throw error
      // A holder that died leaves the lock behind.
      try {
        if (Date.now() - statSync(lock).mtimeMs > 10_000) rmSync(lock, { recursive: true, force: true })
      } catch {}
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25)
    }
  }
  try {
    const all = readAnnotations()
    const next = change({ labels: [], parent: null, ...all[sessionId] })
    if (next.labels.length || next.parent) all[sessionId] = next
    else delete all[sessionId]
    const temporary = `${file()}.${process.pid}.tmp`
    writeFileSync(temporary, JSON.stringify(all), { mode: 0o600 })
    renameSync(temporary, file())
    return next
  } finally {
    rmSync(lock, { recursive: true, force: true })
  }
}

/** A `key=value` label replaces the value its key had. */
const keyOf = (label) => (label.includes('=') ? label.slice(0, label.indexOf('=') + 1) : label)

export function labelSession(sessionId, add = [], { remove = [], replace = false } = {}) {
  const wanted = add.map((label) => label.trim()).filter(Boolean)
  return update(sessionId, (entry) => {
    const kept = replace ? [] : entry.labels.filter((label) => !remove.includes(label) && !wanted.some((next) => keyOf(next) === keyOf(label)))
    return { ...entry, labels: [...kept, ...wanted] }
  })
}

export function setParent(sessionId, parent) {
  if (parent === sessionId) throw new Error('A session cannot be its own parent.')
  return update(sessionId, (entry) => {
    const all = readAnnotations()
    for (let at = parent, seen = new Set(); at && !seen.has(at); at = all[at]?.parent) {
      if (at === sessionId) throw new Error('That parent already descends from this session.')
      seen.add(at)
    }
    return { ...entry, parent: parent || null }
  })
}
