import type { ComposerPromptPart } from './app/types'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

process.chdir(mkdtempSync(path.join(tmpdir(), 'brumby-draft-smoke-')))
const {
  COMPOSER_STASH_MAX,
  flushComposerQueueWrites,
  flushComposerStashWrites,
  preloadLegacyDrafts,
  readComposerDraft,
  readComposerDraftParts,
  readComposerStash,
  scheduleWriteComposerDraft,
  scheduleWriteComposerDraftParts,
  scheduleWriteComposerQueue,
  scheduleWriteComposerStash,
  appendComposerSentHistory,
  readComposerSentHistory,
  readComposerHistoryScope,
  writeComposerHistoryScope,
} = await import('../../lib/tuiComposerState')

scheduleWriteComposerDraft('claude:reader-a', 'reader draft')
scheduleWriteComposerDraft('codex:pane-b', 'pane draft')

assert.equal(readComposerDraft('claude:reader-a'), 'reader draft')
assert.equal(readComposerDraft('codex:pane-b'), 'pane draft')

scheduleWriteComposerDraft('claude:reader-a', '')
assert.equal(readComposerDraft('claude:reader-a'), '')
assert.equal(readComposerDraft('codex:pane-b'), 'pane draft')

// The content behind a draft's placeholders persists with it, and writing the
// text alone keeps it: saved text without it restored "[Pasted ~200 lines]"
// with nothing behind it, which then sent the placeholder literally.
const pastedPart = { id: 'p1', kind: 'text', marker: '[Pasted ~3 lines]', text: 'a\nb\nc' }
scheduleWriteComposerDraft('claude:paste', 'see [Pasted ~3 lines]')
scheduleWriteComposerDraftParts('claude:paste', [pastedPart])
scheduleWriteComposerDraft('claude:paste', 'see [Pasted ~3 lines] and more')
assert.deepEqual(readComposerDraftParts('claude:paste'), [pastedPart], 'a text write keeps the parts')
await new Promise((resolve) => setTimeout(resolve, 400))
const draftFile = JSON.parse(readFileSync(path.join(process.cwd(), '.brumby-data', 'composer-drafts', 'drafts.json'), 'utf8'))
assert.deepEqual(draftFile['claude:paste'], { text: 'see [Pasted ~3 lines] and more', parts: [pastedPart] }, 'parts reach the file')

await preloadLegacyDrafts()
assert.equal(readComposerDraft('claude:paste'), draftFile['claude:paste'].text)
assert.deepEqual(readComposerDraftParts('claude:paste'), [pastedPart])

const queued = [
  {
    id: 'codex:thread-1:1',
    targetKey: 'codex:thread-1',
    text: 'durable follow-up',
    attachments: [],
    promptParts: [],
  },
]
scheduleWriteComposerQueue(queued)
assert.equal(flushComposerQueueWrites(), true)
const queueFile = path.join(process.cwd(), '.brumby-data', 'composer-drafts', 'queue-v1.json')
assert.deepEqual(JSON.parse(readFileSync(queueFile, 'utf8')), { version: 1, entries: queued })

scheduleWriteComposerQueue([])
assert.equal(flushComposerQueueWrites(), true)
assert.deepEqual(JSON.parse(readFileSync(queueFile, 'utf8')), { version: 1, entries: [] })

// ── the stash ──────────────────────────────────────────────────────────────
// A stash exists because you are not ready to send, and "not ready" outlives a
// session — so the entries have to reach disk, carrying their attachments and
// prompt parts rather than text alone.
type StashEntry = { text: string; attachments: unknown[]; promptParts: unknown[] }
const isStashEntry = (value: unknown): value is StashEntry =>
  Boolean(value) && typeof value === 'object' && typeof (value as StashEntry).text === 'string' && Array.isArray((value as StashEntry).attachments)

const shelved: StashEntry[] = [
  { text: 'older idea', attachments: [], promptParts: [] },
  { text: 'newer idea', attachments: [{ id: 'a1', type: 'file' }], promptParts: [] },
]
scheduleWriteComposerStash(shelved)
assert.equal(flushComposerStashWrites(), true)
const stashFile = path.join(process.cwd(), '.brumby-data', 'composer-drafts', 'stash-v1.json')
assert.deepEqual(JSON.parse(readFileSync(stashFile, 'utf8')), { version: 1, entries: shelved })
assert.deepEqual(readComposerStash(isStashEntry), shelved, 'A shelved draft reads back with its attachments, not just its text')

// The cap keeps the newest: dropping the end would discard the draft the user
// just shelved, which is the one they are most likely to want back.
const many = Array.from({ length: COMPOSER_STASH_MAX + 5 }, (_, index) => ({
  text: `entry-${index}`,
  attachments: [],
  promptParts: [],
}))
scheduleWriteComposerStash(many)
assert.equal(flushComposerStashWrites(), true)
const capped = readComposerStash(isStashEntry)
assert.equal(capped.length, COMPOSER_STASH_MAX)
assert.equal(capped[capped.length - 1]?.text, `entry-${COMPOSER_STASH_MAX + 4}`, 'The most recently stashed entry must survive the cap')

// The stash and the follow-up queue are separate files: restoring a shelved
// draft must not disturb work already queued to send.
assert.deepEqual(JSON.parse(readFileSync(queueFile, 'utf8')), { version: 1, entries: [] })

// ── sent history ───────────────────────────────────────────────────────────
// Each prompt records the session it went to, so the history panel can list
// one session's prompts or all of them. A file written before that holds bare
// strings: they must still read, as prompts with no session.
const historyFile = path.join(process.cwd(), '.brumby-data', 'composer-drafts', 'sent-history.json')
writeFileSync(historyFile, JSON.stringify({ entries: ['legacy prompt'] }))
assert.deepEqual(readComposerSentHistory(), [{ text: 'legacy prompt', session: null }], 'legacy entries read with no session')
assert.equal(readComposerHistoryScope(), 'all', 'history lists every prompt until asked otherwise')
appendComposerSentHistory('  Commit and push ', 'claude:a')
appendComposerSentHistory('Commit and push', 'claude:a')
appendComposerSentHistory('Commit and push', 'codex:b')
assert.deepEqual(
  readComposerSentHistory().slice(1),
  [
    { text: 'Commit and push', session: 'claude:a' },
    { text: 'Commit and push', session: 'codex:b' },
  ],
  'a repeat is dropped only when it went to the same session',
)
writeComposerHistoryScope('session')
await new Promise((resolve) => setTimeout(resolve, 400))
const historyStored = JSON.parse(readFileSync(historyFile, 'utf8'))
assert.equal(historyStored.scope, 'session', 'the chosen scope reaches the file')
assert.deepEqual(historyStored.entries.at(-1), { text: 'Commit and push', session: 'codex:b' }, 'entries reach the file with their session')

console.log('Composer drafts remain isolated, and queue and stash commits flush atomically to separate files')

const { computeComposerDraftShape, detectMentionAtCursor } = await import('./app/composerInput')
for (const text of ['', 'one', '/model\nabc', '\n\n', 'abcde\n123456789\n', '!ls', 'ab'.repeat(4000)]) {
  const lines = text.split('\n')
  const wraps = (width: number) => lines.reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / width)), 0)
  const shape = computeComposerDraftShape(text, 4, 7, 3)
  assert.equal(shape.dock, wraps(4))
  assert.equal(shape.window, wraps(7))
  assert.equal(shape.lines, text ? Math.max(lines.length, 3) : 1)
  assert.equal(shape.slashLine, text.startsWith('/') ? lines[0]! : '')
}
const query = 'a'.repeat(60)
assert.deepEqual(detectMentionAtCursor('x @' + query + 'z', 63), { start: 2, query })
assert.equal(detectMentionAtCursor('x @' + query + 'z', 64), null)
assert.equal(detectMentionAtCursor('x@' + query, 62), null)

const { composerAttachmentsForDisplay, runPrepareComposerSubmission, runActiveComposerPromptPartRanges } = await import('./app/actions/composer')
const image = { id: 'img', type: 'image' as const, text: '[image]' }
const mentions = [image, { id: 'file', type: 'file' as const, path: 'notes' }]
const paste = { id: 'paste', kind: 'text' as const, marker: '[paste]', text: 'payload'.repeat(10000) }
const parts: ComposerPromptPart[] = [paste, { id: 'img', kind: 'attachment', marker: '[image]', attachment: image }]
const ctx = {
  activeComposerPromptPartRanges: (text: string, parts: ComposerPromptPart[]) =>
    runActiveComposerPromptPartRanges({ composerTextareaRef: { current: null }, composerPastePartTypeIdRef: { current: null } }, text, parts),
}
for (const text of ['[paste] [image] @notes', '[paste] @notes', '[image]', '']) {
  const sent = runPrepareComposerSubmission(ctx, text, mentions, parts)
  assert.deepEqual(composerAttachmentsForDisplay(ctx, text, mentions, parts), sent.attachments)
  assert.equal(sent.messageText, text.replace('[paste]', paste.text))
}
assert.deepEqual(
  composerAttachmentsForDisplay(
    {
      activeComposerPromptPartRanges: () => {
        throw new Error('unexpected paste expansion')
      },
    },
    '[paste]',
    [],
    [paste],
  ),
  [],
)
console.log('Composer wrap widths, mention boundaries, pasted text and attachment counts passed')

const { registerMentionProvider } = await import('../../lib/plugins/mentionProviders')
const { runComposerMentionSearchEffect } = await import('./app/effects/composer')
const started = Promise.withResolvers<void>()
const release = Promise.withResolvers<void>()
const unregister = registerMentionProvider({
  id: 'draft-test',
  async search(query) {
    started.resolve()
    await release.promise
    return [{ kind: 'plugin', name: query, provider: 'draft-test', insert: query }]
  },
})
let publications = 0
const cancel = runComposerMentionSearchEffect({
  composerMention: { query: 'old', start: 0 },
  composerMentionAgents: [],
  composerMentionProvider: 'codex',
  composerMentionCwd: process.cwd(),
  setComposerMentionResults: () => {
    publications++
  },
  setComposerMentionIndex: () => {},
})
await started.promise
cancel?.()
release.resolve()
await new Promise((resolve) => setTimeout(resolve, 100))
unregister()
assert.equal(publications, 0, 'a late plugin result cannot replace a newer mention menu')
console.log('Composer mention cancellation passed')
