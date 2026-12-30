// Synthetic layout only. Include the cost of isolating a new React snapshot.
import assert from 'node:assert/strict'
import { RowHeightIndex } from './rowHeightIndex'

const length = 60_000
const width = 240
function trial(mode: 'rebuild' | 'page' | 'tail') {
  const estimate = (i: number) => 3 + (i % 11)
  const prefix = new RowHeightIndex(length, estimate)
  let current = prefix
  let range = { start: length, end: length }
  const samples: number[] = []
  let checksum = 0
  for (let i = 0; i < 220; i++) {
    const start = length - width - i * 60
    const next = { start, end: start + width }
    const heightAt = (row: number) => (row >= next.start && row < next.end ? 13 : estimate(row))
    const before = performance.now()
    current =
      mode === 'rebuild'
        ? new RowHeightIndex(length, heightAt)
        : mode === 'tail'
          ? prefix.withTail(length + 8, estimate)
          : current.withPage(range, next, heightAt)
    checksum += current.offset(start + 1) + current.total + current.at(current.total / 2)
    if (i >= 20) samples.push(performance.now() - before)
    range = next
  }
  samples.sort((a, b) => a - b)
  console.log(JSON.stringify({ mode, length, medianUs: Math.round(samples[100]! * 1000), p95Us: Math.round(samples[189]! * 1000) }))
  return checksum
}
assert.equal(trial('rebuild'), trial('page'))
trial('tail')
