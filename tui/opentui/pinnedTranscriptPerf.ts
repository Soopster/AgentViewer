import { threadDocument } from './threadDocument'
import { rawDocument } from './rawTranscript'
// Run with Bun. Keep all workspace loaders and visible readers alive through
// idle, then measure the first and subsequent refresh of an older transcript.
import assert from 'node:assert/strict'
// @ts-ignore Bun-only standalone fixture
import { mock } from 'bun:test'
import { mainTranscriptBudget, TRANSCRIPT_CACHE_BYTES } from './sessionCacheBudget'
import { TranscriptSessionLoader } from './transcriptSessionLoader'

mock.module('./workerUrl', () => ({
  tuiWorkerUrl: () => new URL('./pinnedTranscriptWorker.ts', import.meta.url).href,
}))
const { readTuiSessionDetailAsync } = await import('./sessionDetailWorkerClient')
const { retainTranscriptSession, getTranscriptCardsSync } = await import('./threadingWorkerClient')
const sessions = Number(process.env.TUI_MEMORY_SESSIONS ?? 5)
assert.ok(Number.isSafeInteger(sessions) && sessions >= 2)
async function open(index: number) {
  const session = { provider: 'claude' as const, sessionId: 'held-' + index }
  const loader = new TranscriptSessionLoader(readTuiSessionDetailAsync, 8, TRANSCRIPT_CACHE_BYTES, 2500, retainTranscriptSession, mainTranscriptBudget)
  const release = loader.retainReader(session, 'balanced', true)
  const read = () => loader.read(session, 'balanced', true, 1)
  const detail = await read()
  assert.ok(detail.transcriptCards?.length)
  return { session, loader, release, read, detail }
}

const held: Awaited<ReturnType<typeof open>>[] = []
const timeout = setTimeout(() => {
  throw new Error('Transcript benchmark timed out')
}, 60_000)
try {
  for (let i = 0; i < sessions; i++) {
    const start = performance.now()
    const item = await open(i)
    held.push(item)
    console.log(
      JSON.stringify({
        stage: 'open',
        ms: Math.round(performance.now() - start),
        sessions: held.length,
        messages: rawDocument(item.detail).length,
        rss: process.memoryUsage.rss(),
      }),
    )
  }
  await new Promise((resolve) => setTimeout(resolve, Number(process.env.TUI_MEMORY_IDLE_MS ?? 1500)))
  for (const { loader, session, detail } of held) {
    assert.ok(loader.peek(session, 'balanced', true)?.detail === detail)
    assert.ok(getTranscriptCardsSync(session, threadDocument(detail), 'balanced', true) === detail.transcriptCards)
  }
  console.log(JSON.stringify({ stage: 'idle', ...process.memoryUsage() }))
  const rounds = Number(process.env.TUI_MEMORY_POLL_ROUNDS ?? 0)
  assert.ok(Number.isSafeInteger(rounds) && rounds >= 0)
  const polls = rounds > 0 ? Array.from({ length: sessions * rounds }, (_, i) => i % sessions) : [sessions - 1, 0, 0, sessions - 1, 0]
  for (const index of polls) {
    const item = held[index]!
    const start = performance.now()
    const next = await item.read()
    const reused = next.transcriptCards === item.detail.transcriptCards
    console.log(JSON.stringify({ stage: 'refresh', index, reused, ms: Math.round(performance.now() - start), rss: process.memoryUsage.rss() }))
    assert.ok(reused, 'unchanged polls should preserve displayed card identity even after worker eviction')
    item.detail = next
  }
} finally {
  clearTimeout(timeout)
  for (const item of held) item.release()
}
process.exit(0)
