// The web's view styling cannot drift from the view registry: every field it
// publishes is a real field the Studio labels as drawn on the web, every CSS
// rule names a published field and one of its values, and the strip rules the
// TUI and web share hide what they say they hide.
import { computeSessionStripStats, stripLimitEntries, stripPrEntry, stripStatEntries } from '../lib/sessionStripStats'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { orderStripGroups, shapeStripSegments, stripContextBar, stripFolderLabel, stripSeparatorText } from '../lib/composerStrip'
import { WEB_STYLE_FIELDS, webViewStyleOf } from '../components/message-view/webViewStyle'
import { visibleTranscriptMessages } from '../lib/transcriptVisibility'
import {
  cycleViewSpecValue,
  nestedViewCardStyle,
  viewCardStyle,
  viewSpecDisabledReason,
  VIEW_SPEC_BASES,
  viewSpecDiff,
  webSettingsFromSpec,
  customViewSpec,
  normalizeViewSpecOverrides,
  PRESENTATION_KEYS,
  BUILTIN_VIEW_SPECS,
  VIEW_SPEC_FIELDS,
  WEB_VIEW_FIELDS,
} from '../tui/viewSpec'

const fields = new Map(VIEW_SPEC_FIELDS.map((field) => [field.key as string, field]))
for (const key of WEB_STYLE_FIELDS) {
  assert.ok(fields.has(key), `${key} is not a view field`)
  assert.ok(WEB_VIEW_FIELDS.has(key), `${key} is drawn on the web but the Studio labels it terminal-only`)
}

const { quiet, full, codex } = BUILTIN_VIEW_SPECS
// Exercise every registered value on each editable base, including values
// whose parent setting is temporarily inactive. Studio must retain those.
assert.equal(fields.size, VIEW_SPEC_FIELDS.length)
let combinations = 0
for (const { key, options } of VIEW_SPEC_FIELDS) {
  assert.ok(options.length, key)
  for (const base of VIEW_SPEC_BASES) {
    for (const [index, { value }] of options.entries()) {
      const overrides = normalizeViewSpecOverrides(JSON.parse(JSON.stringify({ [key]: value })))
      const spec = customViewSpec({ base, overrides, id: 'audit', name: 'Audit' })
      assert.equal(spec[key], value, base + ' ' + key)
      assert.equal(cycleViewSpecValue(spec, key), options[(index + 1) % options.length].value, key)
      const reason = viewSpecDisabledReason(spec, key)
      if (reason) assert.match(reason, /^(Set|Turn|Choose|Show) /, key)
      webViewStyleOf(spec)
      viewCardStyle(spec)
      combinations++
    }
  }
}
console.log(`Checked ${combinations} combinations across ${fields.size} settings and ${VIEW_SPEC_BASES.length} bases`)
const hidden = { ...full, scrollbar: 'hidden' as const, scrollbarStyle: 'pill' as const }
assert.match(viewSpecDisabledReason(hidden, 'scrollbarStyle')!, /Scrollbar/)
assert.equal(viewSpecDisabledReason({ ...hidden, scrollbar: 'plain' }, 'scrollbarStyle'), null)
assert.ok(viewSpecDisabledReason({ ...hidden, scrollbar: 'plain' }, 'scrollMarkerJump'))
assert.equal(viewSpecDisabledReason({ ...hidden, scrollbar: 'markers' }, 'scrollMarkerJump'), null)
assert.ok(viewSpecDisabledReason({ ...full, toolsRow: 'count' }, 'toolsLatest'))
assert.equal(viewSpecDisabledReason({ ...full, toolsRow: 'running' }, 'toolsMarks'), null)
assert.equal(viewSpecDisabledReason({ ...full, showThinking: false }, 'showClaudeSummaries'), null)
assert.equal(viewSpecDisabledReason({ ...full, stripContext: false }, 'stripContextStyle'), null)
assert.equal(viewSpecDisabledReason({ ...full, tabs: false, workspaceSwitcher: true, workspaceTabStyle: null }, 'tabStyle'), null)
assert.ok(viewSpecDisabledReason({ ...full, messageLayout: 'bubbles', promptShape: 'band' }, 'limitBubbles'))
assert.equal(viewSpecDisabledReason({ ...full, messageLayout: 'bubbles', promptShape: 'compact' }, 'limitBubbles'), null)
assert.ok(viewSpecDisabledReason({ ...full, sessionRail: false }, 'railStyle'))
assert.ok(viewSpecDisabledReason({ ...full, railStyle: 'explorer' }, 'sessionCards'))
assert.equal(viewSpecDisabledReason({ ...full, sessionRail: null, railStyle: 'standard', sessionCards: true }, 'cardMetadata'), null)
assert.equal(viewSpecDisabledReason({ ...full, agentCards: 'operational' }, 'agentToolMarker'), null)
const nested = nestedViewCardStyle(viewCardStyle({ ...full, diffMarkers: 'bars', diffPreview: false, mutedTools: true, terminalText: true }))
assert.deepEqual([nested.diffMarkers, nested.diffPreview, nested.mutedTools, nested.terminalText], ['bars', false, true, true])
const mixed = {
  uuid: 'a',
  role: 'assistant',
  sessionId: 's',
  blocks: [
    { type: 'thinking', thinking: 'hidden' },
    { type: 'text', text: 'reply' },
  ],
} satisfies Parameters<typeof visibleTranscriptMessages>[0][number]
const system = { ...mixed, role: 'system' as const }
const shown = visibleTranscriptMessages([system, mixed], { cardFilter: 'no-system', showThinking: false })
assert.deepEqual(shown, [{ ...mixed, blocks: [mixed.blocks[1]] }])
assert.equal(mixed.blocks.length, 2)
assert.equal(webViewStyleOf({ ...BUILTIN_VIEW_SPECS.stream, cardFilter: 'prose' }).cardFilter, 'prose')
for (const preset of [codex, BUILTIN_VIEW_SPECS['claude-code'], BUILTIN_VIEW_SPECS.antigravity]) {
  const overrides = normalizeViewSpecOverrides(viewSpecDiff('full', preset))
  const rebuilt = customViewSpec({ id: 'rebuilt', name: 'Rebuilt', base: 'full', overrides })
  assert.deepEqual(rebuilt, preset)
  assert.equal(rebuilt.hideToolbar, false)
  assert.deepEqual(webViewStyleOf(rebuilt, full), webViewStyleOf(preset, preset))
  assert.deepEqual(webSettingsFromSpec(rebuilt, full, overrides), webSettingsFromSpec(preset, preset))
}
assert.equal(codex.tabs, null)
assert.equal(codex.sessionRail, null)
assert.deepEqual(webViewStyleOf(codex, codex), webViewStyleOf(codex, BUILTIN_VIEW_SPECS.stream))
const copied = customViewSpec({ id: 'copy', name: 'Copy', base: 'full', overrides: normalizeViewSpecOverrides(quiet) })
assert.deepEqual(copied, quiet)
assert.deepEqual(webViewStyleOf(copied, full), webViewStyleOf(quiet, quiet))
assert.deepEqual(normalizeViewSpecOverrides({ messageLayout: 'quiet' }), { messageLayout: 'bubbles' })
for (const key of PRESENTATION_KEYS) {
  const field = fields.get(key)!
  if (!WEB_VIEW_FIELDS.has(key)) continue
  for (const { value } of field.options) {
    const override = normalizeViewSpecOverrides({ [key]: value })
    assert.equal(override[key], value)
    for (const spec of [quiet, full, codex, BUILTIN_VIEW_SPECS['claude-code']]) {
      const style = webViewStyleOf({ ...spec, ...override }, spec)
      assert.equal(style[key] ?? full[key], value, key)
    }
  }
}

const published = new Set<string>(WEB_STYLE_FIELDS)
const css = ['view-style', 'view-presentation'].map((name) => readFileSync(new URL('../app/' + name + '.css', import.meta.url), 'utf8')).join('\n')
let rules = 0
for (const [, name, value] of css.matchAll(/\[data-view-([a-z-]+)(?:=['"]([^'"]*)['"])?\]/g)) {
  const key = name!.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
  assert.ok(published.has(key), `view-style.css styles data-view-${name}, which is never set`)
  if (value !== undefined)
    assert.ok(
      fields.get(key)!.options.some((option) => String(option.value) === value),
      `${key} has no value '${value}'`,
    )
  rules += 1
}
assert.ok(rules > 50, 'the selector scan found the stylesheet')

const base = BUILTIN_VIEW_SPECS.stream
assert.deepEqual(webViewStyleOf(base, base), {}, 'a view as it ships changes nothing on the web')
assert.deepEqual(webViewStyleOf({ ...base, workingAnimation: 'flash' }, base), { workingAnimation: 'flash' })
assert.deepEqual(webViewStyleOf({ ...base, stripCost: false }, base), { stripCost: false })
assert.deepEqual(
  webViewStyleOf({ ...base, railStyle: 'explorer', railSections: 'bottom', railFill: 'raised' }, base),
  { railStyle: 'explorer', railSections: 'bottom', railFill: 'raised' },
  'Web View Studio publishes the shared rail settings',
)
assert.deepEqual(
  webViewStyleOf({ ...base, workspaceSwitcher: false }, base),
  { workspaceSwitcher: false },
  'the workspace switcher defaults to shown and can be hidden by the active view',
)

const segments = [
  { text: '▶▶ auto', fg: 'warn' },
  { text: 'model:opus', fg: 'a', part: 'model' as const },
  { text: 'ctx:70% 140k', fg: 'b', part: 'context' as const, urgent: true, percent: 70 },
  { text: 'cost:~$1', fg: 'c', part: 'cost' as const },
  { text: 'main', fg: 'd', part: 'branch' as const },
  { text: '~1', fg: 'e', part: 'git-count' as const },
]
const palette = { muted: 'dim', accent: 'acc', bright: 'lit' }
const shaped = shapeStripSegments(
  segments,
  { ...base, stripModel: false, stripContext: false, stripCost: false, stripGit: 'branch', stripColor: 'muted' },
  palette,
)
assert.deepEqual(
  shaped.map((segment) => segment.fg),
  ['warn', 'b', 'dim'],
  'modes and urgent meters stay, in their own colour',
)
assert.equal(
  shapeStripSegments(segments, base, palette)
    .map((s) => s.text)
    .join(),
  segments.map((s) => s.text).join(),
  'the shipped strip changes nothing',
)
assert.equal(stripSeparatorText('space'), '  ')

const text = (overrides: Partial<typeof base>) =>
  shapeStripSegments([...segments.slice(0, 4), { text: 'effort:auto', fg: 'f', part: 'effort' as const }], { ...base, ...overrides }, palette).map(
    (segment) => segment.text,
  )
assert.deepEqual(text({ stripLabels: 'short' }), ['▶▶ auto', 'm:opus', 'c:70% 140k', '$:~$1', 'e:auto'])
assert.deepEqual(text({ stripLabels: 'none' }), ['▶▶ auto', 'opus', '70% 140k', '~$1', 'effort:auto'], 'a bare "auto" keeps its label')
assert.equal(text({ stripContextStyle: 'bar' })[2], 'ctx:▰▰▰▰▱ 70%')
assert.equal(text({ stripContextStyle: 'percent' })[2], 'ctx:70%')
assert.equal(stripContextBar(1), '▰▱▱▱▱ 1%', 'any use shows')
const ordered = orderStripGroups('location', segments.slice(0, 4), segments.slice(4))
assert.deepEqual(
  ordered.flat().map((segment) => segment.fg),
  ['warn', 'd', 'e', 'a', 'b', 'c'],
  'the warning still leads',
)
assert.equal(stripFolderLabel('/code/app/web', 'parent', 'web'), 'app/web')
assert.equal(stripFolderLabel('C:\\code\\web', 'parent', 'web'), 'code/web')

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString()
const usage = { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 800, cache_creation_input_tokens: 100 }
const edit = (id: string, oldText: string, newText: string) => ({ type: 'tool_use', id, name: 'Edit', input: { old_string: oldText, new_string: newText } })
const stats = computeSessionStripStats([
  { type: 'user', timestamp: at(0), message: { content: 'go' } },
  { type: 'assistant', timestamp: at(5), message: { id: 'a', usage, content: [edit('e1', 'a', 'a\nb\nc\n')] } },
  { type: 'assistant', timestamp: at(6), message: { id: 'a', usage, content: [edit('e2', 'x', 'y')] } },
  { type: 'user', timestamp: at(7), message: { content: [{ type: 'tool_result', tool_use_id: 'e2', is_error: true }] } },
  { type: 'user', timestamp: at(500), message: { content: 'again' } },
  { type: 'assistant', timestamp: at(503), message: { id: 'b', content: [] } },
])
assert.deepEqual(
  stats,
  { lastTokens: { input: 1000, output: 20 }, cacheHitRatio: 0.8, lines: { added: 3, removed: 1 }, activeMs: 10_000 },
  'repeated usage counts once, a failed edit does not count, idle time is not active time',
)
assert.deepEqual(computeSessionStripStats([]), { lastTokens: null, cacheHitRatio: null, lines: null, activeMs: null }, 'no data is no reading')
assert.deepEqual(
  stripStatEntries(stats).map((entry) => entry.text),
  ['tokens:↑1.0k ↓20', 'cache:80% hit', 'lines:~+3 -1', 'active:10s'],
)
const limits = stripLimitEntries([
  { label: '5h', utilization: 40, resetsAt: null },
  { label: '7d', utilization: 80, resetsAt: null },
  { label: 'old', utilization: 99, resetsAt: 1 },
])
const shownLimits = (stripLimits: 'tightest' | 'all' | 'off') =>
  shapeStripSegments(
    limits.map((entry) => ({ ...entry, fg: '' })),
    { ...base, stripLimits },
    palette,
  ).map((entry) => entry.text)
assert.deepEqual(shownLimits('all'), ['limit:5h 40%', 'limit:7d 80%'], 'a window that has reset is gone')
assert.deepEqual(shownLimits('tightest'), ['limit:7d 80%'])
assert.deepEqual(shownLimits('off'), ['limit:7d 80%'], 'a window near its limit always shows')
const pr = {
  number: 12,
  url: '',
  title: '',
  state: 'OPEN',
  isDraft: false,
  mergeable: 'MERGEABLE',
  reviewDecision: 'APPROVED',
  checkRuns: [],
  threads: [],
  reviews: [],
  headRefName: 'a',
  baseRefName: 'main',
}
assert.equal(stripPrEntry(pr as never).text, 'PR #12 Approved')
assert.deepEqual(
  shapeStripSegments(
    stripStatEntries(stats).map((entry) => ({ ...entry, fg: '' })),
    base,
    palette,
  ),
  [],
  'the new readings are off as shipped',
)
console.log('web view style smoke passed')
