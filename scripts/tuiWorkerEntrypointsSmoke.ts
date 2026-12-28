// Every TUI worker the code starts must exist and be in the desktop program: one that is
// missing works from source and fails only in the shipped app. Also pins how workerUrl.ts maps a worker's
// repository path in both layouts.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AHP_ON_DEMAND } from '../lib/ahpSidecar'
import { WEB_NODE_ARGS } from '../lib/tuiAllocatorEnv.mjs'
import { tuiWorkerPaths } from './buildTuiBundle'
import { tuiWorkerUrl } from '../tui/opentui/workerUrl'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const started = tuiWorkerPaths()
assert.ok(started.length >= 6, `found only ${started.length} workers`)
for (const worker of started) assert.ok(existsSync(path.join(root, `${worker}.ts`)), `${worker}.ts does not exist`)
const build = readFileSync(path.join(root, 'scripts/buildDesktopBinary.ts'), 'utf8')
assert.match(build, /tuiWorkerPaths\(\)/, 'the desktop program no longer includes every worker')
assert.match(build, /root: '\.'/, 'the desktop build no longer pins its root')

// The desktop shell starts the web server itself, with what bin/brumby.mjs gives it.
const shell = readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8')
for (const arg of WEB_NODE_ARGS) assert.ok(shell.includes(`"${arg}"`), `the desktop app starts its server without ${arg}`)
assert.ok(shell.includes(`"${AHP_ON_DEMAND}"`), 'the desktop app no longer says how to start the AHP host')

assert.equal(tuiWorkerUrl('plugins/a/tui/w', 'file:///$bunfs/root/brumby-tui'), 'file:///$bunfs/root/plugins/a/tui/w.js')
assert.equal(tuiWorkerUrl('tui/opentui/w', 'file:///B:/~BUN/root/brumby-tui.exe'), 'file:///B:/~BUN/root/tui/opentui/w.js')
assert.equal(tuiWorkerUrl('tui/opentui/w', 'file:///repo/tui/opentui/workerUrl.ts'), 'file:///repo/tui/opentui/w.ts')
console.log(`tui worker entrypoints: PASS (${started.length} workers)`)
