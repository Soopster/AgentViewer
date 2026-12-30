// Plugin blocks and terminal tool formatters: a mod's `blocks` pattern becomes a
// threaded `plugin_block` drawn as a card by the terminal and the HTML export;
// a registered terminal tool formatter draws (or declines) a tool call.
import assert from 'node:assert/strict'
import { parseLocalPluginManifest } from '../lib/plugins/localManifest'
import { syncBlocksFrom } from '../lib/plugins/blockContributions'
import { blockParsersVersion, blockPatternProblem, findPluginBlockRegions, registerBlockParser, subscribeBlockParsers } from '../lib/blockRegistry'
import { buildThreadedMessages, buildThreadedMessagesIncremental } from '../lib/threading'
import { applyPluginSettings, readPluginSettings, withPluginEnabled } from '../lib/plugins/enablement'
import compactMemory from '../plugins/compact-memory-transcript/plugin.json'
import { manifest as projectMemory } from '../plugins/project-memory/manifest'
import { manifest as corrections } from '../plugins/corrections/manifest'
import { formatTranscriptCards, formatTranscriptExpandedText } from '../tui/format'
import { registerTuiToolFormatter } from '../tui/format/registry'
import { exportSessionToHtml } from '../lib/export'

let n = 0
const message = (role: 'user' | 'assistant', content: unknown[]): never =>
  ({ type: role, uuid: `u${++n}`, session_id: 's', parent_tool_use_id: null, message: { role, content } }) as never
const withBlock = (text: string) => buildThreadedMessages([message('user', [{ type: 'text', text }])])

// A mod's declarative pattern.
const parsed = parseLocalPluginManifest(
  {
    id: 'tickets',
    blocks: [{ kind: 'ref', pattern: 'TICKET-(\\d+)', title: 'Ticket {1}', lines: ['opens https://tracker.example/{1}', 'seen: {0}'], tone: 'warning' }],
  },
  new Set(),
)
assert.deepEqual(parsed.problems, [])
const manifest = parsed.manifest!
assert.equal(manifest.blocks?.[0]?.kind, 'ref')
syncBlocksFrom([manifest])
const threaded = withBlock('before TICKET-42 after')
const blocks = threaded[0]!.blocks
assert.deepEqual(
  blocks.map((block) => block.type),
  ['text', 'plugin_block', 'text'],
)
const pluginBlock = blocks[1] as Extract<(typeof blocks)[number], { type: 'plugin_block' }>
assert.equal(pluginBlock.kind, 'tickets.ref')
assert.equal(pluginBlock.card.title, 'Ticket 42')
assert.deepEqual(pluginBlock.card.lines, ['opens https://tracker.example/42', 'seen: TICKET-42'])
assert.equal(pluginBlock.text, 'TICKET-42')

// Terminal and export draw it without any per-renderer code.
const [card] = formatTranscriptCards(threaded)
assert.ok(
  card!.lines.some((entry) => entry.text.includes('Ticket 42')),
  'terminal card shows the title',
)
assert.ok(formatTranscriptExpandedText(threaded).includes('opens https://tracker.example/42'), 'expanded terminal text shows the lines')
const html = exportSessionToHtml({ sessionId: 's', summary: 'S' }, [message('user', [{ type: 'text', text: 'see TICKET-7' }])])
assert.ok(html.includes('Ticket 7') && html.includes('data-kind="tickets.ref"'), 'export draws the block')

// Withdrawn with its plugin; nothing changes for text no parser claims.
syncBlocksFrom([])
assert.deepEqual(
  withBlock('before TICKET-42 after')[0]!.blocks.map((block) => block.type),
  ['text'],
)

const memoryManifest = parseLocalPluginManifest(compactMemory, new Set()).manifest!
const memoryManifests = [projectMemory, corrections, memoryManifest]
const settings = readPluginSettings()
const prompt = [
  'Review the changes.',
  '<brumby_project_memory>\nProject memory notes.\n\n### Check the relevant smoke\nNote body.\n</brumby_project_memory>',
  '<brumby_corrections>\nPrior corrections.\n- Check both renderers.\n</brumby_corrections>',
].join('\n\n')
const messages = [message('user', [{ type: 'text', text: prompt }]), message('assistant', [{ type: 'text', text: 'Reviewing.' }])]
const cards = () => buildThreadedMessages(messages)[0]!.blocks.flatMap((block) => (block.type === 'plugin_block' ? [block.card] : []))
syncBlocksFrom(memoryManifests)
assert.deepEqual(
  cards().map((card) => card.lines),
  [['Check the relevant smoke'], ['Check both renderers.']],
)
const cache = { messages, threaded: buildThreadedMessages(messages), parserVersion: blockParsersVersion() }
const appended = [...messages, message('user', [{ type: 'text', text: 'Continue.' }])]
assert.ok(buildThreadedMessagesIncremental(appended, cache))
let observedVersion = cache.parserVersion
const stopObserving = subscribeBlockParsers(() => {
  observedVersion = blockParsersVersion()
})
applyPluginSettings(withPluginEnabled(settings, compactMemory.id, false))
syncBlocksFrom(memoryManifests)
assert.ok(observedVersion > cache.parserVersion)
assert.equal(buildThreadedMessagesIncremental(appended, cache), null, 'parser changes invalidate an otherwise reusable transcript')
assert.deepEqual(
  cards().map((card) => card.title),
  ['Project memory recalled', 'Learned corrections shown'],
)
applyPluginSettings(withPluginEnabled(settings, compactMemory.id, true))
syncBlocksFrom(memoryManifests)
assert.deepEqual(
  cards().map((card) => card.lines),
  [['Check the relevant smoke'], ['Check both renderers.']],
)
applyPluginSettings(settings)
stopObserving()
syncBlocksFrom([])

// Bounded patterns, refused up front.
for (const bad of [{ pattern: '' }, { pattern: 'x'.repeat(201) }, { pattern: '(a+)+$' }, { pattern: '(' }, { pattern: 'a', flags: 'g' }])
  assert.ok(blockPatternProblem(bad), `refused ${bad.pattern.slice(0, 12)}`)
assert.ok(parseLocalPluginManifest({ id: 'bad', blocks: [{ kind: 'x', pattern: '(a+)+$', title: 't' }] }, new Set()).problems.length)
assert.ok(parseLocalPluginManifest({ id: 'bad', blocks: [{ kind: 'x', pattern: 'a' }] }, new Set()).problems.length, 'a title is required')

// A faulty or lying parser contributes nothing and cannot blank a transcript.
const stopThrow = registerBlockParser({
  id: 'throws',
  find() {
    throw new Error('boom')
  },
})
const stopLie = registerBlockParser({
  id: 'lies',
  find: () => [{ start: 5, end: 999, kind: 'x', card: { pluginId: 'p', title: 't', lines: [], tone: 'info' } }],
})
assert.deepEqual(findPluginBlockRegions('short'), [])
assert.deepEqual(
  withBlock('plain text')[0]!.blocks.map((block) => block.type),
  ['text'],
)
stopThrow()
stopLie()

// Terminal tool formatters: registered by tool name, newest first, null defers, restore on unregister.
const toolMessages = buildThreadedMessages([
  message('assistant', [{ type: 'tool_use', id: 't1', name: 'Mystery', input: { q: 1 } }]),
  message('user', [{ type: 'tool_result', tool_use_id: 't1', content: 'out' }]),
])
const bodyOf = () =>
  formatTranscriptCards(toolMessages)[0]!
    .lines.map((entry) => entry.text)
    .join('\n')
const builtIn = bodyOf()
assert.ok(!builtIn.includes('MYSTERY'))
const stopOlder = registerTuiToolFormatter(['Mystery'], { preview: () => [{ text: 'MYSTERY-OLD', tone: 'tool' }] })
const stopNewer = registerTuiToolFormatter(['Mystery'], {
  preview: () => [{ text: 'MYSTERY-NEW', tone: 'tool' }],
  expanded: () => [{ text: 'MYSTERY-FULL', tone: 'tool' }],
})
assert.ok(bodyOf().includes('MYSTERY-NEW') && !bodyOf().includes('MYSTERY-OLD'))
assert.ok(formatTranscriptExpandedText(toolMessages).includes('MYSTERY-FULL'))
const stopDecline = registerTuiToolFormatter(['Mystery'], { preview: () => null })
assert.ok(bodyOf().includes('MYSTERY-NEW'), 'a declining formatter hands over to the next')
stopDecline()
stopNewer()
assert.ok(bodyOf().includes('MYSTERY-OLD'), 'removing the newest restores the older')
stopOlder()
assert.equal(bodyOf(), builtIn, 'built-in formatting returns')
console.log('block registry smoke passed')
