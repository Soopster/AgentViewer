import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

// Browsing sessions must not keep the ones left behind. Callbacks made in different renders can hold each other's
// scope, and then every transcript opened stays reachable: 2GB of heap after this walk, against 250MB. Nothing on
// screen shows it, and it has come back once.
const run = spawnSync(process.execPath, [path.join(import.meta.dirname, 'inputPerf.tsx')], {
  cwd: path.join(import.meta.dirname, '../..'),
  encoding: 'utf8',
  timeout: 110_000,
  maxBuffer: 64 * 1024 * 1024,
  env: { ...process.env, INPUT_FIXTURE_DISTINCT: '1', INPUT_MEMORY: '1', INPUT_SCENARIO: 'sidebar-walk' },
})
const line = run.stdout?.match(/MEMORY (\{.*\})/)?.[1]
assert(line, `the walk reported no memory:\n${run.stdout?.slice(-600)}\n${run.stderr?.slice(-600)}`)
const { before, after } = JSON.parse(line) as Record<'before' | 'after', { heapSize: number }>
const kept = (after.heapSize - before.heapSize) / 1e6
assert(kept < 300, `browsing kept ${kept.toFixed(0)}MB of heap: something holds the transcripts already left`)
console.log(`browse memory smoke ok (${kept.toFixed(0)}MB kept)`)
