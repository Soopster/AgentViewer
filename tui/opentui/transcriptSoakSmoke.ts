import assert from 'node:assert/strict'
import { TranscriptSoak } from './transcriptSoak'

const mib = 1024 ** 2
const run = new TranscriptSoak(64)
for (const value of [500, 501, 900, 499, 500, 500, 1500, 500, 500]) run.record(value * mib)
assert.equal(run.result().status, 'insufficient')
run.record(500 * mib)
assert.equal(run.result().status, 'passed')
assert.equal(run.result().peakBytes, 1500 * mib)
for (let i = 0; i < 480; i++) run.record(564 * mib)
assert.equal(run.result().status, 'passed')
for (const value of [620, 750, 990]) run.record(value * mib)
const result = run.result()
assert.equal(result.status, 'regressed')
assert.equal(result.growthBytes, 120 * mib)
assert.throws(() => new TranscriptSoak(NaN))
assert.throws(() => run.record(0))
console.log('Transcript soak thresholds passed')
