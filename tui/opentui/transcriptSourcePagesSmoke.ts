import { SourcePagePool } from './transcriptSourceStore'
import { isStreamGhostCard } from './app/streamGhost'
import assert from 'node:assert/strict'
import { buildThreadedMessages } from '../../lib/threading'
import { taskRegistryMessage } from '../../lib/taskRegistry'
import { findSessionPullRequest } from '../../lib/github/sessionPr'
import { formatTranscriptCards, formatTranscriptCard, deferTranscriptCardSearchText, deferredToolSummary } from '../format'
import { buildInputPerfMessages } from './inputPerfFixture'
import { rewindCandidates } from './rewindTargets'
import { packedLineCount, packedMarkdownLength } from './transcriptBodies'
import {
  coldTranscriptFingerprint, installTranscriptSource, packTranscriptSource,
  readerPullRequest, rememberSourcePullRequest, sourcePageMetrics,
} from './transcriptSourcePages'

const raw = buildInputPerfMessages('realistic', 1600, 'foreground')
const thread = buildThreadedMessages(raw)
const cards = thread.map(row => formatTranscriptCard(row, 'balanced', undefined, undefined, undefined, true))
const wire = structuredClone(packTranscriptSource(raw, thread, cards))
assert.ok(wire.sourcePages?.length)
assert.ok(wire.toolSummaries?.size)
assert.equal(Object.getOwnPropertyDescriptor(thread[0]!, 'blocks')?.get, undefined)
const disk = new SourcePagePool(0)
installTranscriptSource(wire, disk)
assert.equal(disk.usage().resident, 0)
assert.equal(disk.usage().spilled, wire.sourcePages.reduce((size, page) => size + page.bytes.byteLength, 0))
delete wire.sourcePages
rememberSourcePullRequest(wire.threadedMessages, wire.pullRequest)
const display = wire.transcriptCards.map((card, i) =>
  deferTranscriptCardSearchText(card, wire.threadedMessages[i], wire.toolSummaries?.get(i)))
assert.ok(display.some(card => packedLineCount(card) !== undefined))
assert.ok(display.slice(-128).every(card => packedLineCount(card) === undefined))
assert.deepEqual(readerPullRequest(wire.threadedMessages), findSessionPullRequest(thread))
assert.deepEqual(wire.threadedMessages.map(taskRegistryMessage), thread.map(taskRegistryMessage))
assert.deepEqual(wire.rawMessages.map(row => row.uuid), raw.map(row => row.uuid))
for (const [i, summary] of wire.toolSummaries!) assert.deepEqual(deferredToolSummary(display[i]!), summary)
assert.deepEqual(sourcePageMetrics.decoded, { content: 0, blocks: 0, body: 0 })

const first = wire.threadedMessages.find(row => Object.getOwnPropertyDescriptor(row, 'blocks')?.get)!
const held = first.blocks
assert.equal(sourcePageMetrics.decoded.blocks, 1)
assert.equal(first.blocks, held)
assert.deepEqual(wire.threadedMessages, thread)
assert.deepEqual(structuredClone(wire.rawMessages), raw)
assert.deepEqual(rewindCandidates(wire.rawMessages), rewindCandidates(raw))
const eager = formatTranscriptCards(thread)
const closed = display.filter(card => packedLineCount(card) !== undefined)
assert.ok(closed.length)
assert.deepEqual(display.map(card => card.searchHaystackLower), eager.map(card => card.searchHaystackLower))
assert.ok(closed.every(card => packedLineCount(card) !== undefined), 'search permanently opened a foreground body')
for (let i = 0; i < display.length; i++) {
  assert.deepEqual(display[i]!.expandedLines, eager[i]!.expandedLines)
  assert.deepEqual(display[i]!.codeBlocks, eager[i]!.codeBlocks)
  assert.equal(display[i]!.searchText, eager[i]!.searchText)
}
assert.ok(sourcePageMetrics.decoded.content && sourcePageMetrics.decoded.body)
assert.equal(coldTranscriptFingerprint(raw), coldTranscriptFingerprint(structuredClone(raw)))
const changed = structuredClone(raw)
changed[301]!.message.content = 'changed in the middle'
assert.notEqual(coldTranscriptFingerprint(raw), coldTranscriptFingerprint(changed))
assert.notEqual(coldTranscriptFingerprint(raw), coldTranscriptFingerprint(raw.slice(0, -1)))
const large = structuredClone(raw)
large[8]!.message.content = 'x'.repeat(1024 * 1024)
const split = structuredClone(packTranscriptSource(large, thread, cards))
installTranscriptSource(split)
assert.equal(Object.getOwnPropertyDescriptor(split.rawMessages[8]!.message, 'content')?.get, undefined)
assert.deepEqual(split.rawMessages, large)
const markdownContent = '## Working set\n| Name | Value |\n|---|---|\n' + '| old | cold |\n'.repeat(100)
const prose = Array.from({ length: 512 }, (_, i) => ({ ...eager[0]!, key: String(i), markdownContent: markdownContent + i }))
const delivery = structuredClone(packTranscriptSource([], [], prose))
installTranscriptSource(delivery, disk)
const cold = delivery.transcriptCards[1]!
const before = sourcePageMetrics.decoded.body
assert.equal(packedMarkdownLength(cold), markdownContent.length + 1)
assert.equal(isStreamGhostCard(cold), false)
assert.equal(sourcePageMetrics.decoded.body, before)
assert.equal(cold.markdownContent, markdownContent + 1)
assert.deepEqual(cold.expandedLines, prose[1]!.expandedLines)
assert.equal(sourcePageMetrics.decoded.body, before + 1)
assert.equal(packedMarkdownLength(cold), markdownContent.length + 1, 'reading permanently opened a page')
const mounted = cold.expandedLines
assert.equal(mounted, cold.expandedLines)
cold.markdownContent = 'edited'
assert.equal(cold.markdownContent, 'edited')
assert.equal(cold.expandedLines, mounted)
assert.equal(packedLineCount(cold), undefined)
assert.equal(delivery.transcriptCards[2]!.markdownContent, markdownContent + 2)
const fallback = new SourcePagePool(0, 0)
const page = fallback.install('content', new Uint8Array([42]))
assert.deepEqual(fallback.usage(), { resident: 1, spilled: 0 })
assert.equal(fallback.read(page.data)[0], 42)
console.log('Foreground pages passed for metadata, task projections, rewind, search, exports, edits and oversized messages')
