// Pin compressed pages across simulated readers, then close the readers.
// Generate distinct buffers to avoid accidentally measuring shared backing stores.
import assert from 'node:assert/strict'
import { SourcePagePool } from './transcriptSourceStore'

const pool = process.env.TUI_SOURCE_STORE_MEMORY_ONLY === '1' ? new SourcePagePool(Infinity) : new SourcePagePool()
const bun = (globalThis as unknown as { Bun: { gc(sync: boolean): void; shrink(): void } }).Bun
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 10))
  bun.gc(true)
  await new Promise((resolve) => setTimeout(resolve, 10))
  bun.shrink()
}
async function readers() {
  const pages = []
  for (let reader = 0; reader < 10; reader++) {
    for (let part = 0; part < 96; part++) {
      pages.push(pool.install('body', new Uint8Array(65536).fill((reader + part) % 256)))
      if (part % 32 === 31) await settle()
    }
  }
  await settle()
  const { resident, spilled } = pool.usage()
  console.log(JSON.stringify({ resident, spilled, rss: process.memoryUsage.rss() }))
  assert.equal(resident + spilled, 60 * 1024 ** 2)
  if (process.env.TUI_SOURCE_STORE_MEMORY_ONLY !== '1') assert.equal(resident, 512 * 1024)
  for (let i = 0; i < pages.length; i += 37) {
    assert.equal(pool.read(pages[i]!.data)[65535], Math.floor(i / 96) + (i % 96))
  }
}
await readers()
for (let i = 0; i < 20 && pool.usage().spilled + pool.usage().resident; i++) await settle()
assert.deepEqual(pool.usage(), { resident: 0, spilled: 0 })
console.log('Source page pool passed')
