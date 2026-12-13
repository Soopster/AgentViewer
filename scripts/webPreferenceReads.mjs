// Run with node --import tsx scripts/webPreferenceReads.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

const cwd = process.cwd()
const dir = await fs.mkdtemp(path.join(tmpdir(), 'web-preferences-'))
const original = fs.readFile
const file = path.join(dir, '.agent-viewer-data', 'tui.json')
let reads = 0
try {
  process.chdir(dir)
  await fs.mkdir(path.dirname(file))
  await fs.writeFile(file, JSON.stringify({ sidebarSort: 'time', hideScratchSessions: true, padding: 'a'.repeat(250000) }))
  fs.readFile = (...args) => {
    if (String(args[0]).endsWith('/.agent-viewer-data/tui.json')) reads++
    return original(...args)
  }
  syncBuiltinESMExports()
  const prefs = await import('../lib/tuiState.ts')
  const start = performance.now()
  for (let i = 0; i < 50; i++) {
    const [sort, hidden, settled] = await Promise.all([
      prefs.getConfiguredTuiSidebarSort(), prefs.getConfiguredTuiHideScratchSessions(),
      prefs.getConfiguredTuiShowSettledSessions(), prefs.getConfiguredTuiCustomViews(),
    ])
    assert.deepEqual([sort, hidden, settled], ['time', true, false])
  }
  console.log({ reads, elapsedMs: performance.now() - start })
  assert.equal(reads, 50)
  const pending = prefs.getConfiguredTuiSidebarSort()
  const write = prefs.setConfiguredTuiSidebarSort('project')
  assert.equal(await prefs.getConfiguredTuiSidebarSort(), 'project')
  await Promise.all([pending, write])
  await fs.writeFile(file, JSON.stringify({ sidebarSort: 'time' }))
  assert.equal(await prefs.getConfiguredTuiSidebarSort(), 'time')
} finally {
  fs.readFile = original
  syncBuiltinESMExports()
  process.chdir(cwd)
  await fs.rm(dir, { recursive: true, force: true })
}
