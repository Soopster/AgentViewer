import { getComposerHistoryIndex } from './composerHistoryIndex'
import { indexComposerMessages, visibleComposerMessages } from '../../lib/composerTranscript'
import { ThreadDocument, withThreadDocument, threadDocumentMetrics } from './threadDocument'
import { RawDocument, withRawDocument } from './rawTranscript'
import { installDurableCheckpoint, persistedTurnProgress, summarizeDurableSessionMessages } from './messageFingerprint'
import { SourcePagePool } from './transcriptSourceStore'
import { isStreamGhostCard } from './app/streamGhost'
import assert from 'node:assert/strict'
import { buildThreadedMessages } from '../../lib/threading'
import { taskRegistryMessage } from '../../lib/taskRegistry'
import { findSessionPullRequest } from '../../lib/github/sessionPr'
import { formatTranscriptCards, formatTranscriptCard, deferTranscriptCardSearchText, deferredToolSummary } from '../format'
import { buildInputPerfMessages } from './inputPerfFixture'
import { rewindCandidate, rewindCandidates } from './rewindTargets'
import { hasCardCode, hasCardImages, hasCardPatch, packedLineCount, packedMarkdownLength } from './transcriptBodies'
import { coldTranscriptFingerprint, matchesColdTranscript, installTranscriptSource, packTranscriptSource, sourcePageMetrics } from './transcriptSourcePages'

const raw = buildInputPerfMessages('realistic', 1600, 'foreground')
const thread = buildThreadedMessages(raw)
const cards = thread.map((row) => formatTranscriptCard(row, 'balanced', undefined, undefined, undefined, true))
const wire = structuredClone(packTranscriptSource(raw, thread, cards))
assert.ok(wire.sourcePages?.length)
assert.ok(wire.toolSummaries?.size)
assert.equal(Object.getOwnPropertyDescriptor(thread[0]!, 'blocks')?.get, undefined)
const disk = new SourcePagePool(0)
// Installing takes the bytes.
const wireBytes = wire.sourcePages.reduce((size, page) => size + (page.bytes as Uint8Array).byteLength, 0)
const parts = installTranscriptSource(wire, disk)
const doc = RawDocument.build(wire.rawMessages, parts.raw, undefined, 0, false, wire.checkpoint)
wire.rawMessages = doc.array()
assert.equal(disk.usage().resident, 0)
assert.equal(disk.usage().spilled, wireBytes)
assert.ok(wire.sourcePages.every((page) => !(page.bytes as Uint8Array).byteLength))
delete wire.sourcePages
assert.ok(wire.checkpoint)
installDurableCheckpoint(wire.rawMessages, wire.checkpoint)
assert.deepEqual(summarizeDurableSessionMessages(wire.rawMessages), summarizeDurableSessionMessages(raw))
const durable = raw.filter((row) => !row.ephemeral)
for (const count of [0, durable.length - 2, durable.length - 1, durable.length, durable.length + 1]) {
  const progress = persistedTurnProgress(wire.rawMessages, count)
  const start = count < durable.length ? count : Math.max(0, count - 1)
  assert.equal(
    progress.assistant,
    durable.slice(start).some((row) => row.type === 'assistant'),
  )
  assert.equal(
    progress.user,
    durable.slice(count).some((row) => row.type === 'user'),
  )
  assert.equal(progress.settled, progress.assistant || durable.length - count >= 2)
}
const indexed = ThreadDocument.build(wire.threadedMessages, parts.thread, undefined, 0, false, wire.pullRequest)
const display = wire.transcriptCards.map((card, i) => deferTranscriptCardSearchText(card, indexed.toolSource(i), wire.toolSummaries?.get(i)))
assert.ok(display.some((card) => packedLineCount(card) !== undefined))
assert.ok(display.slice(-128).every((card) => packedLineCount(card) === undefined))
assert.deepEqual(indexed.linkedPr(), findSessionPullRequest(thread))
assert.deepEqual(
  indexed.taskRows(),
  thread.map(taskRegistryMessage).filter((row) => row.blocks.length),
)

for (const [i, summary] of wire.toolSummaries!) assert.deepEqual(deferredToolSummary(display[i]!), summary)
// What every open asks is answered from page headers: whether the transcript was compacted, and the PR it opened.
assert.equal(doc.compacted, false)
const compactedRaw = raw.slice()
compactedRaw[70] = {
  ...raw.find((row) => row.type === 'user')!,
  uuid: 'compaction',
  message: { role: 'user', content: 'This session is being continued from a previous conversation that ran out of context.' },
} as (typeof raw)[number]
const compactedWire = structuredClone(packTranscriptSource(compactedRaw, [], []))
const compactedDoc = RawDocument.build(compactedWire.rawMessages, installTranscriptSource(compactedWire, disk).raw)
assert.equal(compactedDoc.compacted, true, 'a compaction in a packed page')
assert.equal(RawDocument.build([], [], compactedDoc, 70, true).compacted, false, 'a rewind to before it, inside its page')
assert.equal(RawDocument.build([], [], compactedDoc, 71, true).compacted, true)
assert.equal(RawDocument.build([compactedRaw[70]!], [], doc, raw.length, true).compacted, true, 'a compaction in the loaded rows')
for (const rows of [thread.slice(0, 20), []]) {
  assert.notEqual(packTranscriptSource(raw, rows, []).pullRequest, undefined, 'the worker names the PR, or none, whatever the length')
  assert.notEqual(packTranscriptSource(raw.slice(0, 20), rows, []).pullRequest, undefined)
}
assert.deepEqual(sourcePageMetrics.decoded, { content: 0, blocks: 0, body: 0 })

const detail = withThreadDocument(withRawDocument({}, doc), indexed)
const beforeLive = threadDocumentMetrics.compatibilityViews
const liveIndex = getComposerHistoryIndex(detail, durable.length - 8)
const recentIds = new Set(
  durable
    .slice(-8)
    .filter((row) => row.type === 'user')
    .map((row) => row.uuid),
)
const eagerIndex = indexComposerMessages(thread, recentIds)
assert.deepEqual(liveIndex.recentUsers, eagerIndex.recentUsers)
const incoming = [{ ...thread.at(-1)!, uuid: 'fresh-assistant' }, ...thread.slice(-8)]
assert.deepEqual(visibleComposerMessages(incoming, liveIndex), visibleComposerMessages(incoming, eagerIndex))
assert.equal(threadDocumentMetrics.compatibilityViews, beforeLive)
assert.deepEqual(sourcePageMetrics.decoded, { content: 0, blocks: 0, body: 0 })

const oldest = rewindCandidates(raw).at(-1)!
assert.equal(rewindCandidate(wire.rawMessages, 'missing'), undefined)
assert.equal(sourcePageMetrics.decoded.content, 0)
assert.deepEqual(rewindCandidate(wire.rawMessages, oldest.uuid), oldest)
assert.ok(sourcePageMetrics.decoded.content <= 1)
const first = indexed.toolSource(parts.thread[0]!.start)!
const held = first.blocks
assert.equal(sourcePageMetrics.decoded.blocks, 1)
assert.equal(first.blocks, held)
assert.deepEqual(Array.from(indexed.array()), thread)
assert.equal(indexed.array()[parts.thread[0]!.start]!.blocks, held)
assert.deepEqual(
  wire.rawMessages.map((row) => row.uuid),
  raw.map((row) => row.uuid),
)
assert.deepEqual(structuredClone(wire.rawMessages), raw)
assert.deepEqual(rewindCandidates(wire.rawMessages), rewindCandidates(raw))
const eager = formatTranscriptCards(thread)
const closed = display.filter((card) => packedLineCount(card) !== undefined)
assert.ok(closed.length)
assert.deepEqual(
  display.map((card) => card.searchHaystackLower),
  eager.map((card) => card.searchHaystackLower),
)
assert.ok(
  closed.every((card) => packedLineCount(card) !== undefined),
  'search permanently opened a foreground body',
)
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
const fingerprint = coldTranscriptFingerprint(raw)
assert.ok(matchesColdTranscript(structuredClone(raw), fingerprint))
assert.ok(!matchesColdTranscript(changed, fingerprint))
assert.ok(!matchesColdTranscript(raw.slice(1), fingerprint))
const recent = raw.slice()
recent[recent.length - 1] = { ...raw.at(-1)!, uuid: 'live-edit' }
let inspectedOldest = false
Object.defineProperty(recent, 0, {
  get() {
    inspectedOldest = true
    return raw[0]
  },
})
assert.ok(!matchesColdTranscript(recent, fingerprint))
assert.equal(inspectedOldest, false, 'a tail edit should reject the baseline without visiting old messages')
const large = structuredClone(raw)
large[8]!.message.content = 'x'.repeat(1024 * 1024)
const split = structuredClone(packTranscriptSource(large, thread, cards))
split.rawMessages = RawDocument.build(split.rawMessages, installTranscriptSource(split).raw).array()
assert.equal(Object.getOwnPropertyDescriptor(split.rawMessages[8]!.message, 'content')?.get, undefined)
assert.deepEqual(Array.from(split.rawMessages), large)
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
// Patches and inline images can dominate cards with only one visible line.
// Directory scans need to know they exist without decoding the payload.
const attachments: typeof eager = Array.from({ length: 512 }, (_, i) => ({
  ...eager[0]!,
  key: 'patch-' + i,
  category: 'diff' as const,
  lines: [],
  expandedLines: [],
  editDiff: '--- a/file\n+++ b/file\n' + ('+line ' + i + '\n').repeat(512),
  images: i % 2 ? ['data:image/png;base64,' + 'YQ=='.repeat(1024) + i] : undefined,
}))
const imageOnly = { ...attachments[1]!, editDiff: undefined, markdownContent: undefined, codeBlocks: undefined }
attachments[3] = { ...imageOnly, key: 'empty', expandedLines: [{ text: 'No visible content', tone: 'default' }] }
attachments[4] = { ...imageOnly, key: 'code', codeBlocks: [{ key: 'ts', lang: 'ts', content: 'let x = 1' }] }
attachments[5] = { ...imageOnly, key: 'text', expandedLines: [{ text: '  見出し  ', tone: 'default' }] }
const payload = structuredClone(packTranscriptSource([], [], attachments))
const target = payload.transcriptCards[1]!
assert.equal(target.editDiff, undefined, 'cold patch still crossed the wire as text')
assert.equal(target.images, undefined, 'cold image still crossed the wire as text')
assert.equal(payload.transcriptCards.at(-1)!.editDiff, attachments.at(-1)!.editDiff)
installTranscriptSource(payload, disk)
const decodedBefore = sourcePageMetrics.decoded.body
assert.deepEqual(payload.transcriptCards.map(isStreamGhostCard), attachments.map(isStreamGhostCard))
assert.deepEqual(
  payload.transcriptCards.map(hasCardImages),
  attachments.map((row) => !!row.images?.length),
)
assert.deepEqual(
  payload.transcriptCards.map(hasCardPatch),
  attachments.map((row) => !!row.editDiff),
)
assert.deepEqual(
  payload.transcriptCards.map(hasCardCode),
  attachments.map((row) => !!row.codeBlocks?.length),
)
assert.equal(sourcePageMetrics.decoded.body, decodedBefore, 'visibility opened a patch')
assert.equal(target.editDiff, attachments[1]!.editDiff)
const mountedImages = target.images
assert.deepEqual(mountedImages, attachments[1]!.images)
assert.equal(target.images, mountedImages)
assert.equal(sourcePageMetrics.decoded.body, decodedBefore + 1)
target.editDiff = 'changed'
assert.equal(target.images, mountedImages)
assert.equal(target.editDiff, 'changed')
assert.equal(payload.transcriptCards[2]!.editDiff, attachments[2]!.editDiff)
assert.equal(payload.transcriptCards[2]!.images, undefined)
const fallback = new SourcePagePool(0, 0)
const page = fallback.install('content', new Uint8Array([42]))
assert.deepEqual(fallback.usage(), { resident: 1, spilled: 0 })
assert.equal(fallback.read(page.data)[0], 42)
console.log('Foreground pages passed for metadata, task projections, rewind, search, exports, edits and oversized messages')
