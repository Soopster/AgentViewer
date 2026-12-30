// Run in a fresh Bun process. Isolate one cold build from worker startup,
// React and the terminal. The peak includes the synthetic provider input.
import assert from 'node:assert/strict'
import { buildDisplayRows } from './transcriptDisplay'
import { TranscriptPages, type PageQuery } from './transcriptPages'
import { buildInputPerfMessages } from './inputPerfFixture'

const query: PageQuery = {
  session: { sessionId: 'bench', provider: 'claude' },
  revision: 1,
  generation: 0,
  density: 'balanced',
  showToolCalls: true,
  count: 48,
  scrollback: { showThinking: true, showSubagents: true },
}
const pages = new TranscriptPages()
try {
  const start = performance.now()
  const input = buildInputPerfMessages('realistic', 24000, 'bench')
  const result = await pages.read('session', query, () => buildDisplayRows(input, query))
  const ms = Math.round(performance.now() - start)
  const peakMiB = process.resourceUsage().maxRSS / 1024
  assert.equal(result.start, result.total - 48)
  assert.equal(result.directory?.entries.keys.length, result.total)
  console.log(JSON.stringify({ messages: input.length, groups: result.total, delivered: result.rows.length, ms, peakMiB }))
} finally {
  pages.clear()
}
