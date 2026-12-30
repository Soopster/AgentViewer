/** @jsxImportSource @opentui/react */
// Custom transcript views end to end, against the real root: a stored view is
// restored at boot (with fields the registry does not know dropped), the View
// Studio opens from the `v` menu, its changes draw on the live transcript, a
// save lands in tui.json and the menu, Esc discards with a confirm, and a
// delete takes two presses and falls back to the view's base.
import React from 'react'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { measureEditText, SelectRenderable, type ScrollBoxRenderable, type TextareaRenderable } from '@opentui/core'
import { testRender, act } from './testRender'
import {
  BUILTIN_VIEW_SPECS,
  customViewSpec,
  getPluginViews,
  normalizeCustomViews,
  webSettingsFromSpec,
  VIEW_SPEC_FIELDS,
  VIEW_SPEC_SECTIONS,
  type ViewSpecKey,
} from '../viewSpec'
import { NERD_FONT_ICONS } from './icons'
import { streamLineMarker } from './app/transcriptStyle'
import type { TuiTranscriptCard } from '../format'

const workdir = path.join(mkdtempSync(path.join(tmpdir(), 'brumby-view-studio-')), 'studio')
mkdirSync(path.join(workdir, '.brumby-data'), { recursive: true })
process.chdir(workdir)
process.env.BRUMBY_UI_RECIPES_DIR = path.join(workdir, 'recipes')
process.env.BRUMBY_ADAPTIVE_UI_DIR = path.join(workdir, 'adaptive-ui')
const stateFile = path.join(workdir, '.brumby-data', 'tui.json')
// A view saved by an earlier run, carrying a field and a value this build does not know.
writeFileSync(
  stateFile,
  JSON.stringify({
    transcriptView: 'stream',
    customViewId: 'view-9',
    customViews: [{ id: 'view-9', name: 'Seeded', base: 'stream', overrides: { markers: 'codex', bogus: 1, promptBand: 'nope', iconSet: 'invalid' } }],
  }),
)
const [seededView] = normalizeCustomViews(JSON.parse(readFileSync(stateFile, 'utf8')).customViews)
assert.deepEqual(
  seededView!.overrides,
  { promptMarker: '›', replyMarker: '•' },
  'unknown fields and values are dropped on read, and the old markers field becomes the prompt and reply glyphs',
)
assert.equal(customViewSpec(seededView!).iconSet, 'standard')
assert.equal(customViewSpec(seededView!).scrollbarStyle, 'solid')
assert.equal(customViewSpec(seededView!).scrollbarIconSet, 'standard')
for (const glyph of Object.values(NERD_FONT_ICONS)) {
  assert.equal(glyph.length, 1, 'icon must be in the BMP')
  for (const widthMethod of ['unicode', 'wcwidth'] as const) {
    assert.equal(measureEditText(glyph, { widthMethod }), 1, 'icon must occupy one terminal cell')
  }
}
for (const [tone, icon, standard] of [
  ['result_ok', 'success', '●'],
  ['result_error', 'error', '×'],
  ['system', 'system', '▲'],
] as const) {
  const line = { text: 'Activity', tone }
  assert.equal(streamLineMarker(line, 'assistant', 'standard'), standard)
  assert.equal(streamLineMarker(line, 'assistant', 'nerd-font'), NERD_FONT_ICONS[icon])
}

const { buildThreadedMessages } = await import('../../lib/threading')
const { formatTranscriptCards } = await import('../format')
type SessionMessage = import('../../lib/types').SessionMessage
const session = { sessionId: 'studio', provider: 'claude' as const, cwd: workdir, summary: 'Studio', lastModified: 1_600_000_000_000 }
let n = 0
const message = (type: 'user' | 'assistant', content: unknown): SessionMessage => ({
  type,
  uuid: `studio-${(n += 1)}`,
  session_id: session.sessionId,
  parent_tool_use_id: null,
  timestamp: '2020-09-13T12:00:00.000Z',
  message: { role: type, content } as SessionMessage['message'],
})
const rawMessages = [
  message('user', 'Why does the pool respawn?'),
  message('assistant', 'Only cwd and thinking transitions respawn it.'),
  message('user', 'Thanks.'),
  message('assistant', [
    { type: 'thinking', thinking: 'Inspecting the fixture.\n\nThe diagnostics look good.', reasoning: { startedAt: 1000, completedAt: 2500, tokens: 81 } },
  ]),
  ...Array.from({ length: 8 }, (_, index) => {
    const id = `studio-tool-${index}`
    const shell = index >= 2 && index % 2 === 0
    const output = index === 6 ? Array.from({ length: 10 }, (_, row) => `long output ${row + 1}`).join('\n') : shell ? `diagnostic-${index}` : 'fixture source'
    return [
      message('assistant', [
        {
          type: 'tool_use',
          id,
          name: shell ? 'Bash' : 'Read',
          input: shell ? { command: `echo diagnostic-${index}` } : { file_path: `/tmp/fixture-${index}.ts` },
        },
      ]),
      message('user', [{ type: 'tool_result', tool_use_id: id, content: output }]),
    ]
  }).flat(),
  message('assistant', [{ type: 'tool_use', id: 'studio-failed', name: 'Bash', input: { command: 'check fixture' } }]),
  message('user', [{ type: 'tool_result', tool_use_id: 'studio-failed', content: 'failure details belong under the command', is_error: true }]),
  { ...message('assistant', 'Context compaction completed.'), provider: 'codex' as const },
  message('assistant', [
    {
      type: 'tool_use',
      id: 'studio-edit',
      name: 'FileChange',
      input: {
        changes: [
          {
            path: 'src/activity.ts',
            kind: 'update',
            diff: 'diff --git a/src/activity.ts b/src/activity.ts\n--- a/src/activity.ts\n+++ b/src/activity.ts\n@@ -1 +1 @@\n-before\n+patched activity fixture\n',
          },
        ],
      },
    },
  ]),
  message('user', [{ type: 'tool_result', tool_use_id: 'studio-edit', content: 'Applied a file change' }]),
  message('assistant', 'Any time.'),
]
const threadedMessages = buildThreadedMessages(rawMessages)
const detail = {
  info: session,
  rawMessages,
  threadedMessages,
  transcriptCards: formatTranscriptCards(threadedMessages),
  transcriptCardsDensity: 'balanced' as const,
  transcriptCardsShowToolCalls: true,
  contextUsage: null,
}

const specifier = 'bun:test'
const { mock } = (await import(specifier)) as { mock: { module: (name: string, factory: () => unknown) => void } }
const client = await import('./sessionDetailWorkerClient')
mock.module('./sessionDetailWorkerClient', () => ({
  ...client,
  readTuiSessionsAsync: async () => [session],
  readTuiSessionDetailAsync: async () => detail,
  warmTranscriptAsync: async () => {},
}))
const metadata = await import('./metadataWorkerClient')
mock.module('./metadataWorkerClient', () => ({ ...metadata, readTuiSessionMetadataAsync: async () => ({ currentModel: null, contextUsage: null }) }))
const service = await import('../../lib/tui/service')
mock.module('../../lib/tui/service', () => ({
  ...service,
  readTuiProvider: async () => 'claude',
  readTuiSessions: async () => [session],
  readTuiSessionDetail: async () => detail,
  readTuiSessionMetadata: async () => ({ models: [], currentModel: null, contextUsage: null }),
  readTuiRuntimeActivity: async () => ({ running: [], waiting: [], attention: [] }),
  listTuiRunningSessions: async () => [],
  prewarmTuiSession: async () => {},
  readTuiSlashCommands: async () => [],
  readTuiComposerOptions: async () => ({ agents: [], models: [] }),
  readTuiSessionReaderState: async () => null,
  writeTuiSessionReaderState: async () => {},
}))
const { default: App } = await import('./App')
const { toolCallWidth } = await import('./app/TranscriptCard')
const { installTuiPluginTranscriptViews } = await import('./shell/pluginTranscriptViews')
installTuiPluginTranscriptViews()
const sharedDefault = getPluginViews().find((view) => view.id === 'view-studio.my-default')
assert.ok(sharedDefault)
assert.equal(sharedDefault.name, 'My Default')
assert.equal(customViewSpec(sharedDefault).messageLayout, 'continuous')
assert.equal(customViewSpec(sharedDefault).iconSet, 'slant')
const { visibleCardsForTranscriptView, lightweightTranscriptRows } = await import('./app/transcriptRows')
const { scrollbackGroups } = await import('./scrollbackDocument')
const { visibleTranscriptMessages } = await import('../../lib/transcriptVisibility')
const imported = buildThreadedMessages(
  ['[Bash completed]', '[Bash completed]', '[Bash failed]', '[Bash completed]'].map((text, i) => ({
    ...message('assistant', text),
    uuid: i < 3 ? 'history:fixture:0:' + i : 'native',
  })),
)
const expectedHistory = ['Ran 2 shell commands', '[Bash failed]', '[Bash completed]']
assert.deepEqual(
  visibleTranscriptMessages(imported, BUILTIN_VIEW_SPECS.codex).map((row) => row.blocks[0]?.type === 'text' && row.blocks[0].text),
  expectedHistory,
)
assert.deepEqual(
  visibleCardsForTranscriptView(formatTranscriptCards(imported), BUILTIN_VIEW_SPECS.codex).map((card) => card.lines[0]?.text),
  expectedHistory,
)
assert.equal(visibleTranscriptMessages(imported, BUILTIN_VIEW_SPECS.full).length, 4)
const visibilityMessages = buildThreadedMessages([
  { ...message('assistant', [{ type: 'thinking', thinking: 'Tracing the leak.' }]), provider: 'claude' },
  message('user', '<task-notification><task-id>check</task-id><summary>Check completed</summary></task-notification>'),
  { ...message('assistant', [{ type: 'thinking', thinking: 'Reasoning', reasoning: { tokens: 8 } }]), provider: 'codex' },
  message('assistant', 'Ordinary answer'),
])
const visibilityCards = formatTranscriptCards(visibilityMessages)
assert.deepEqual(visibilityCards[1]?.notice, { tone: 'green', text: 'Check completed' })
assert.deepEqual(
  visibilityCards.map((card) => card.contentKind),
  ['summary', 'notification', 'thinking', undefined],
)
assert.match(visibilityCards[0]!.lines[0]!.text, /Tracing the leak.*summary/)
assert.equal(visibilityCards[1]!.role, 'assistant')
const defaults = customViewSpec(sharedDefault)
assert.deepEqual([defaults.showClaudeSummaries, defaults.showBackgroundNotifications, defaults.showThinking], [true, true, false])
for (let mask = 0; mask < 8; mask++) {
  const overrides = { showClaudeSummaries: !!(mask & 1), showBackgroundNotifications: !!(mask & 2), showThinking: !!(mask & 4) }
  const spec = customViewSpec(normalizeCustomViews([{ ...seededView, base: 'scrollback', overrides }])[0]!)
  const expected = visibilityMessages.filter((_, i) => i === 3 || mask & (1 << i)).map((row) => row.uuid)
  const rows = visibilityCards.map((card) => ({ card }))
  assert.deepEqual(
    [...scrollbackGroups(rows, spec, (row) => row.card)].flat().map((row) => row.card.key),
    expected,
  )
  assert.deepEqual(
    visibleCardsForTranscriptView(visibilityCards, spec).map((card) => card.key),
    expected,
  )
  assert.deepEqual(
    lightweightTranscriptRows(visibilityCards, spec).map((card) => card.key),
    expected,
  )
  assert.deepEqual(
    visibleTranscriptMessages(visibilityMessages, spec).map((row) => row.uuid),
    expected,
  )
}
for (const iconSet of ['nerd-font', 'powerline'] as const) {
  const preset = getPluginViews().find((view) => view.id === `view-studio.${iconSet}`)
  assert.ok(preset)
  assert.equal(customViewSpec(preset).iconSet, iconSet)
}
const claudePreset = BUILTIN_VIEW_SPECS['claude-code']
assert.equal(claudePreset.toolRows, 'compact-counts')
assert.equal(claudePreset.turnBoundaries, 'varied-line')
assert.equal(claudePreset.workingAnimation, 'pulse')
assert.equal(webSettingsFromSpec(claudePreset, claudePreset).density, 'dense')
assert.equal(webSettingsFromSpec(claudePreset, claudePreset).timelineWidth, 'full')
assert.equal(webSettingsFromSpec(claudePreset, claudePreset, { density: 'dense' }).density, 'dense')
assert.equal(webSettingsFromSpec(claudePreset, claudePreset, { textWidth: 'full' }).timelineWidth, 'full')
assert.equal(webSettingsFromSpec({ ...claudePreset, density: 'comfortable', transcriptWidth: 'centered' }, claudePreset).timelineWidth, 'centered')
assert.equal(BUILTIN_VIEW_SPECS.scrollback.workingAnimation, 'spinner')
const [savedClaude] = normalizeCustomViews([
  {
    id: 'claude-custom',
    name: 'Claude custom',
    base: 'claude-code',
    overrides: {
      workingAnimation: 'steady',
      toolRows: 'dim',
    },
  },
])
assert.equal(customViewSpec(savedClaude!).workingAnimation, 'steady')
assert.equal(customViewSpec(savedClaude!).toolRows, 'dim')
// Tool call width: a stored choice survives validation, and only tool cards follow it.
const [toolWide] = normalizeCustomViews([{ id: 'tool-wide', name: 'Tool wide', base: 'stream', overrides: { toolWidth: '100' } }])
assert.equal(customViewSpec(toolWide!).toolWidth, '100')
assert.equal(normalizeCustomViews([{ id: 'tool-bad', name: 'Bad', base: 'stream', overrides: { toolWidth: '7' } }])[0]?.overrides.toolWidth, undefined)
assert.equal(BUILTIN_VIEW_SPECS.stream.toolWidth, 'auto')
const toolCard = { category: 'technical' } as TuiTranscriptCard
const proseCard = { category: 'conversation' } as TuiTranscriptCard
assert.equal(toolCallWidth(toolCard, 'auto', 200, 104), null)
assert.equal(toolCallWidth(toolCard, 'prose', 200, 104), 104)
assert.equal(toolCallWidth(toolCard, 'full', 200, 104), 200)
assert.equal(toolCallWidth(toolCard, '120', 200, 104), 120)
assert.equal(toolCallWidth(toolCard, '120', 90, 80), 90)
assert.equal(toolCallWidth({ category: 'diff' } as TuiTranscriptCard, '80', 200, 104), 80)
assert.equal(toolCallWidth(proseCard, '80', 200, 104), null)
assert.equal(customViewSpec(savedClaude!).turnBoundaries, 'varied-line')

const setup = await testRender(<App />, { width: 150, height: 44, kittyKeyboard: true })
const settle = async (ms = 250) => {
  await act(async () => {
    await setup.flush()
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}
const frame = () => setup.captureCharFrame()
const fail = (message: string): never => {
  throw new Error(`${message}\n${frame()}`)
}
const press = async (key: string) => {
  act(() => {
    setup.mockInput.pressKey(key)
  })
  await settle(180)
  if (process.env.STUDIO_DEBUG && studioOpen())
    console.log(
      `after ${key}:\n` +
        frame()
          .split('\n')
          .filter((row) => row.includes('▸') || row.includes('Why does'))
          .join('\n'),
    )
}
// Sections past the ninth have no digit key, so go to the ninth and step with Tab.
const section = async (name: string) => {
  const index = [...VIEW_SPEC_SECTIONS, 'Plugins'].indexOf(name)
  assert.ok(index >= 0, name)
  await press(String(Math.min(index + 1, 9)))
  for (let i = 9; i <= index; i++) await press('\t')
}
const selectField = async (key: ViewSpecKey) => {
  const field = VIEW_SPEC_FIELDS.find((candidate) => candidate.key === key)!
  await section(field.section)
  const index = VIEW_SPEC_FIELDS.filter((candidate) => candidate.section === field.section).indexOf(field)
  for (let i = 0; i < index; i += 1) {
    act(() => {
      setup.mockInput.pressKey('j')
    })
    await settle(30)
  }
}
const pressEnter = async () => {
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle(250)
}
const pressEscape = async () => {
  act(() => {
    setup.mockInput.pressEscape()
  })
  await settle(250)
}
const promptRow = () =>
  frame()
    .split('\n')
    .find((row) => row.includes('Why does the pool respawn?')) ?? ''
const stored = () =>
  JSON.parse(readFileSync(stateFile, 'utf8')) as {
    customViews?: Array<{ id: string; name: string; overrides: Record<string, unknown> }>
    customViewId?: string | null
    transcriptView?: string
  }
const studioOpen = () => frame().includes('VIEW STUDIO')
const focusIconField = async (key: ViewSpecKey) => {
  await section('Icons')
  const fields = VIEW_SPEC_FIELDS.filter((field) => field.section === 'Icons')
  const index = fields.findIndex((field) => field.key === key)
  for (let i = 0; i < index; i += 1) {
    act(() => {
      setup.mockInput.pressKey('j')
    })
    await settle(30)
  }
  if (!frame().includes(`preview · ${fields[index]?.label.toLowerCase()}`)) fail(`the Icons section did not focus ${key}`)
}

try {
  await settle(2500)
  await pressEnter()
  if (!/› Why does the pool respawn\?/.test(promptRow())) fail('the stored custom view (codex markers) was not restored at boot')

  async function highlightView(target: string) {
    const menu = setup.renderer.root.findDescendantById('transcript-view-menu')
    const select = menu
      ?.getChildren()
      .flatMap((child) => child.getChildren())
      .find((child) => child instanceof SelectRenderable)
    for (let i = 0; select && i < select.options.length && select.getSelectedOption()?.value !== target; i += 1) {
      act(() => {
        setup.mockInput.pressArrow('up')
      })
      await settle(100)
    }
    if (select?.getSelectedOption()?.value !== target) fail(`View Studio could not highlight the ${target} view`)
  }

  const cliCase = process.env.VIEW_STUDIO_CASE
  if (cliCase === 'antigravity') {
    await act(async () => {
      setup.resize(150, 52)
    })
    await settle()
    await press('v')
    await highlightView('builtin:antigravity')
    await press('n')
    const sample = () => {
      const box = setup.renderer.root.findDescendantById('view-studio-specimen')!
      return frame()
        .split('\n')
        .slice(box.y, box.y + box.height)
        .map((line) => line.slice(box.x, box.x + box.width))
        .join('\n')
    }
    if (process.env.STUDIO_DEBUG) console.log('Idle preview\n' + sample())
    assert.match(sample(), /─{12,}[\s\S]*> Why is the build slow/)
    assert.ok(sample().includes('● Ran (npm run build)'))
    assert.ok(sample().includes('● Explored 1 file (README.md)'))
    assert.match(sample(), /\? for shortcuts +auto · Gemini Helium · high/)
    assert.doesNotMatch(sample(), /Working|Follow-up|Thought for/)
    await selectField('workingAnimation')
    assert.ok(sample().includes('Working'))
    console.log('View Studio Antigravity preview passed')
    await act(async () => setup.renderer.destroy())
    process.exit(0)
  }
  if (cliCase === 'claude' || cliCase === 'codex') {
    const isCodex = cliCase === 'codex'
    const label = cliCase.toUpperCase()
    if (isCodex) {
      await act(async () => {
        setup.resize(150, 60)
      })
      await settle()
    }
    await press('v')
    await highlightView(isCodex ? 'builtin:codex' : 'builtin:claude-code')
    await press('n')
    if (!studioOpen() || !frame().includes(`${label} copy`)) fail(`View Studio did not open the ${label} draft`)
    if (!frame().includes(isCodex ? 'Ran npm run build' : 'Ran 1 shell command')) fail('the specimen did not preview the tool row style')
    if (!frame().includes(isCodex ? 'Worked for 2m' : ' · done ')) fail('the specimen did not preview the new turn summary')
    await selectField('workingAnimation')
    if (!frame().includes('preview · working animation') || !frame().includes(isCodex ? 'status text' : 'subtle pulse'))
      fail('Studio did not preview the working animation setting')
    await press(isCodex ? 'h' : 'l')
    if (!frame().includes('steady')) fail('Studio did not offer the steady indicator')
    await press('l')
    await press('l')
    if (!frame().includes('flashing marker') || !frame().includes('✦ Working')) fail('Studio did not preview the flashing marker')
    await press('s')
    const saved = stored().customViews?.find((view) => view.name === `${label} copy`)
    if (saved?.overrides.workingAnimation !== 'flash') fail('Studio did not save the working animation override')
    const restored = normalizeCustomViews(stored().customViews).find((view) => view.id === saved?.id)
    if (!restored || customViewSpec(restored).workingAnimation !== 'flash') fail('Studio did not restore the animation override')
    console.log(`View Studio ${label} preset preview and save smoke passed`)
    await act(async () => setup.renderer.destroy())
    process.exit(0)
  }

  // ── the menu lists it, checked ──
  await press('v')
  if (!frame().includes('★ Seeded ✓')) fail('the v menu does not list the restored custom view as current')
  await pressEscape()

  // ── a new view from STREAM ──
  await press('v')
  await highlightView('builtin:stream')
  await press('n')
  if (!studioOpen()) fail('n in the v menu did not open the View Studio')
  if (!frame().includes('Base  ‹')) fail('the studio shows no base')
  if (!frame().includes('STREAM copy')) fail('a view cloned from STREAM is not named after it')

  for (const [width, height] of [
    [210, 46],
    [64, 33],
    [150, 44],
  ] as const) {
    await act(async () => {
      setup.resize(width, height)
    })
    await settle()
    const tabs = setup.renderer.root.findDescendantById('view-studio-tabs')!
    if (process.env.STUDIO_DEBUG)
      console.log(
        'Studio width',
        width,
        '\n' +
          frame()
            .split('\n')
            .map((line) => line.slice(setup.renderer.root.findDescendantById('view-studio')!.x))
            .join('\n'),
      )
    for (const name of VIEW_SPEC_SECTIONS) {
      const tab = setup.renderer.root.findDescendantById('view-studio-tab:' + name)!
      assert.ok(tab.y >= tabs.y && tab.y < tabs.y + tabs.height, name + ' fits the tab area')
      assert.ok(
        frame()
          .split('\n')
          [tab.y]?.slice(tab.x, tab.x + tab.width)
          .includes(name),
        name,
      )
    }
    assert.ok(frame().includes('/ Search'))
    assert.ok(frame().includes(' s save '))
    if (width === 210) {
      const specimen = () => {
        const box = setup.renderer.root.findDescendantById('view-studio-specimen')!
        return frame()
          .split('\n')
          .slice(box.y, box.y + box.height)
          .map((line) => line.slice(box.x, box.x + box.width))
          .join('\n')
      }
      await selectField('tabStyle')
      await press('l')
      assert.match(specimen(), /Default · chrome[\s\S]*╭─+[\s\S]*Draft · underline[\s\S]*━━━/)
      await press('u')
      assert.ok(!specimen().includes('Draft ·'))
      await selectField('composerPrompt')
      await press('l')
      await press('l')
      assert.ok(specimen().includes('> Follow-up…'))
      await press('u')
      await selectField('density')
      const choice = setup.renderer.root.findDescendantById('view-studio-choice:density:comfortable')!
      await act(async () => {
        await setup.mockMouse.click(choice.x + 2, choice.y)
      })
      await settle()
      assert.ok(frame().includes('✓ comfortable') && frame().includes('Changed 1'))
      await press('u')
      await section('Layout')
      const panel = setup.renderer.root.findDescendantById('view-studio')!
      const before = [panel.width, panel.height, tabs.x, tabs.y]
      const plugins = setup.renderer.root.findDescendantById('view-studio-tab:Plugins')!
      await act(async () => {
        await setup.mockMouse.click(plugins.x + 1, plugins.y)
      })
      await settle()
      const after = setup.renderer.root.findDescendantById('view-studio-tabs')!
      assert.deepEqual([panel.width, panel.height, after.x, after.y], before)
      assert.ok(frame().includes('Plugin settings') && frame().includes('Open ›') && frame().includes('Why is the build slow?'))
      await pressEscape()
    }
  }
  await press('/')
  for (const key of 'focus stripe') await press(key)
  if (!frame().includes('Borderless focus stripe') || !frame().includes('1 / 1')) fail('search did not find focus across categories')
  await pressEnter()
  await press('l')
  await press('c')
  if (!frame().includes('Changed 1') || !frame().includes('Borderless focus stripe')) fail('changed settings did not show the edit')
  await press('u')
  if (!frame().includes('No changes')) fail('reset left a stale changed field')
  await pressEscape()

  // Plugin settings get the keys while open and preserve the transcript draft.
  await section('Plugins')
  if (!setup.renderer.root.findDescendantById('view-studio-plugin:omni-bar-settings')) fail('the studio does not offer Omni Bar settings')
  await press('j')
  await pressEnter()
  if (!setup.renderer.root.findDescendantById('omni-bar-settings')) fail('View Studio did not open the Omni Bar editor')
  await pressEnter()
  const { omniLayoutStore } = await import('../../plugins/omni-bar/tui/storage')
  assert.equal(omniLayoutStore.get().find((item) => item.id === 'history')?.enabled, true)
  assert.match(readFileSync(path.join(workdir, '.brumby-data', 'omni-bar.json'), 'utf8'), /"id": "history",\s*"enabled": true/)
  await press('r')
  await pressEscape()
  if (setup.renderer.root.findDescendantById('omni-bar-settings') || !frame().includes('STREAM copy'))
    fail('closing plugin settings lost the View Studio draft')
  const { applyPluginSettings, readPluginSettings, withPluginEnabled } = await import('../../lib/plugins/enablement')
  const pluginSettings = readPluginSettings()
  await act(async () => applyPluginSettings(withPluginEnabled(pluginSettings, 'omni-bar', false)))
  await settle()
  assert.equal(setup.renderer.root.findDescendantById('view-studio-plugin:omni-bar-settings'), undefined)
  assert.ok(setup.renderer.root.findDescendantById('view-studio-plugin:session-alerts'))
  await act(async () => applyPluginSettings(pluginSettings))
  await settle()
  const pluginsTab = setup.renderer.root.findDescendantById('view-studio-tab:Plugins')!
  assert.ok(pluginsTab, 're-enabling the plugin restores its Studio section')
  await act(async () => {
    await setup.mockMouse.click(pluginsTab.x + 1, pluginsTab.y)
  })
  await settle()
  const omniEntry = setup.renderer.root.findDescendantById('view-studio-plugin:omni-bar-settings')!
  await act(async () => {
    await setup.mockMouse.click(omniEntry.x + 1, omniEntry.y)
  })
  await settle()
  assert.ok(setup.renderer.root.findDescendantById('omni-bar-settings'))
  await pressEscape()

  const clickPlugin = async (id: string) => {
    const entry = setup.renderer.root.findDescendantById(`view-studio-plugin:${id}`)
    assert.ok(entry, `View Studio did not list ${id}`)
    await act(async () => {
      await setup.mockMouse.click(entry.x + 1, entry.y)
    })
    await settle(500)
  }
  const { writeCardRule } = await import('../../lib/adaptiveUi/store')
  writeCardRule({ id: 'studio-card', status: 'draft', match: { tool: 'StudioTool' }, title: 'Studio card', blocks: [{ type: 'text', text: 'Test card' }] })
  await clickPlugin('adaptive-ui')
  for (let i = 0; i < 30 && !frame().includes('studio-card'); i++) await settle(100)
  if (!frame().includes('studio-card')) fail('View Studio did not open Adaptive UI')
  await press('c')
  await press('q')
  const cardInput = setup.renderer.root.findDescendantById('adaptive-ui-change-input') as TextareaRenderable | undefined
  assert.equal(cardInput?.plainText, 'q', 'the Adaptive UI input did not receive a key its overlay declined')
  await pressEscape()
  await pressEscape()
  if (!frame().includes('STREAM copy')) fail('Adaptive UI did not return to the draft')

  const { readSessionAlertMode } = await import('../../plugins/session-alerts/tui/modeStore')
  await clickPlugin('session-alerts')
  if (!frame().includes('Session alerts')) fail('View Studio did not open Session Alerts')
  const initialAlertMode = readSessionAlertMode()
  await pressEnter()
  assert.notEqual(readSessionAlertMode(), initialAlertMode, 'the alert editor did not receive Enter')
  await pressEscape()
  if (!frame().includes('STREAM copy')) fail('Session Alerts did not return to the draft')

  // Style → Prompt marker: cycle to › and watch the live transcript change.
  await section('Messages')
  await press('j')
  if (!/❯ Why does the pool respawn\?/.test(promptRow())) fail("a view from STREAM does not start with STREAM's markers")
  await press('l')
  if (!/› Why does the pool respawn\?/.test(promptRow())) fail('changing Markers did not change the live transcript')
  await focusIconField('iconSet')
  if (!/Icon set\s+‹ Standard ›/.test(frame())) fail('the icon set did not default to Standard')
  await press('l')
  if (!frame().includes(`${NERD_FONT_ICONS.repository} Git`)) fail('the preview did not render the selected font icons')
  if (!frame().split('\n')[0]?.includes(NERD_FONT_ICONS.repository)) fail('the draft did not reach the live Omni Bar')
  if (!/› Why does the pool respawn\?/.test(promptRow())) fail('Nerd Font displaced the explicit prompt marker')
  const composer = () => setup.renderer.root.findDescendantById('composer-textarea') as TextareaRenderable
  const composerPrompt = () => setup.renderer.root.findDescendantById('composer-prompt-icon')
  const draftInput = composer()
  if (!draftInput || !composerPrompt() || !frame().includes(`${NERD_FONT_ICONS.model} model:`)) fail('the composer did not inherit Nerd Font icons')
  await act(async () => {
    draftInput.setText('Draft retained while changing icons')
  })
  await focusIconField('composerIconSet')
  await press('l')
  if (!/Composer icons\s+‹ Standard ›/.test(frame())) fail('Studio did not set the composer override')
  if (composerPrompt() || frame().includes(`${NERD_FONT_ICONS.model} model:`)) fail('the override did not clear composer icons')
  if (!frame().split('\n')[0]?.includes(NERD_FONT_ICONS.repository)) fail('the composer override changed the toolbar icon set')
  assert.equal(composer(), draftInput, 'changing icon set keeps the mounted composer')
  assert.equal(draftInput.plainText, 'Draft retained while changing icons')
  await act(async () => {
    draftInput.setText('')
  })
  // ── the bottom strip reaches the live dock ──
  {
    const change = async (key: ViewSpecKey) => {
      await selectField(key)
      await press('l')
    }
    await change('stripBadge')
    if (!frame().includes('[CLAUDE]')) fail('the bracketed badge did not reach the dock')
    await change('stripLabels')
    if (!/e:auto/.test(frame()) || /effort:auto/.test(frame())) fail('short labels did not reach the dock and the preview')
    await change('stripEffort')
    if (/e:auto/.test(frame())) fail('hiding effort left it on the strip')
    const dockHeight = () => setup.renderer.root.findDescendantById('composer-dock')!.height
    const oneRow = dockHeight()
    await change('stripDuration')
    await change('stripRows')
    if (dockHeight() !== oneRow + 1) fail(`a second strip row did not add one row to the composer (${oneRow} -> ${dockHeight()})`)
    const statRow = setup.renderer.root.findDescendantById('composer-dock-strip-stats') ?? setup.renderer.root.findDescendantById('chat-composer-strip-stats')
    if (!statRow || statRow.height !== 1) fail('the second strip row is not in the live composer')
    await change('stripRows')
    if (dockHeight() !== oneRow) fail('one row did not give the composer row back')
    await change('stripDuration')
    // Back to as shipped, so the saved view and later checks are unaffected.
    for (const key of ['stripEffort', 'stripLabels', 'stripBadge'] as const) {
      await change(key)
      const field = VIEW_SPEC_FIELDS.find((candidate) => candidate.key === key)!
      for (let i = 2; i < field.options.length; i += 1) await press('l')
    }
  }
  await focusIconField('popupIconSet')
  await press('l')
  if (!/Popup icons\s+‹ Standard ›/.test(frame())) fail('Studio did not set the popup override')
  await focusIconField('scrollbarIconSet')
  await press('l')
  if (!/Scrollbar icons\s+‹ Nerd Font ›/.test(frame())) fail('Scrollbar icons did not cycle to Nerd Font')
  await selectField('cursor')
  await press('l')
  if (!frame().includes('none (scroll)')) fail('Cursor did not cycle to none')
  await selectField('scrollbarStyle')
  await press('l')
  await press('l')
  if (!/Scrollbar style\s+‹ Pill ›/.test(frame())) fail('Scrollbar style did not cycle to Pill')
  const thumbPreview = setup.renderer.root.findDescendantById('view-studio-scrollbar-thumb')
  if (!thumbPreview || frame().split('\n')[thumbPreview.y]?.[thumbPreview.x] !== '╻') fail('Pill did not render in the View Studio preview')

  // Rename and save.
  await press('r')
  for (let i = 0; i < 16; i += 1) {
    act(() => {
      setup.mockInput.pressBackspace()
    })
    await settle(40)
  }
  for (const ch of 'Focus') await press(ch)
  await pressEnter()
  if (!frame().includes('Focus')) fail('the rename did not reach the name field')
  await press('s')
  if (studioOpen()) fail('s did not close the studio')
  await settle(400)
  {
    const state = stored()
    const focus = state.customViews?.find((view) => view.name === 'Focus')
    assert.ok(focus, `the saved view is in tui.json: ${JSON.stringify(state)}`)
    assert.equal(state.customViewId, focus.id, 'the saved view is the active one')
    assert.equal(focus.overrides.cursor, 'none')
    assert.equal(focus.overrides.promptMarker, '›', 'the prompt marker change is stored')
    const reloaded = normalizeCustomViews(state.customViews).find((view) => view.id === focus.id)!
    assert.equal(customViewSpec(reloaded).iconSet, 'nerd-font', 'the saved icon setting survives a reload')
    assert.equal(customViewSpec(reloaded).composerIconSet, 'standard', 'the saved area override survives a reload')
    assert.equal(customViewSpec(reloaded).popupIconSet, 'standard', 'the saved popup override survives a reload')
    assert.equal(customViewSpec(reloaded).scrollbarStyle, 'pill')
    assert.equal(customViewSpec(reloaded).scrollbarIconSet, 'nerd-font')
    assert.ok(!('bogus' in (state.customViews?.find((view) => view.id === 'view-9')?.overrides ?? {})), 'the unknown field is not written back')
  }
  await press('?')
  if (!frame().includes('> type to filter')) fail('the popup override did not reach the command palette')
  await pressEscape()
  await press('v')
  if (!frame().includes('★ Focus ✓')) fail('the saved view is not the checked row in the v menu')

  // ── edit, change, Esc asks, Esc again discards ──
  await press('e')
  if (!studioOpen() || !frame().includes('Focus')) fail('e on a custom row did not open it in the studio')
  await focusIconField('iconSet')
  await press('l')
  if (!frame().includes(NERD_FONT_ICONS['powerline-end'])) fail('switching to Powerline did not paint a segment')
  await press('u')
  if (!/Icon set\s+‹ Standard ›/.test(frame())) fail('reset did not restore the base icon set')
  await pressEscape()
  if (!frame().includes('Discard changes?')) fail('Esc with unsaved changes did not ask first')
  await pressEscape()
  if (studioOpen()) fail('the second Esc did not discard')
  if (!frame().split('\n')[0]?.includes(NERD_FONT_ICONS.repository)) fail('discarding did not restore the saved Nerd Font setting')
  if (!/› Why does the pool respawn\?/.test(promptRow())) fail('discarding left the edited markers on screen')
  if (stored().customViews?.find((view) => view.name === 'Focus')?.overrides.promptMarker !== '›') fail('discarding changed the stored view')

  // ── delete takes two presses and falls back to the base ──
  await press('v')
  await press('e')
  await press('x')
  if (!frame().includes('x again deletes')) fail('the first x did not ask to confirm')
  await press('x')
  if (studioOpen()) fail('the second x did not delete')
  await settle(400)
  {
    const state = stored()
    assert.ok(!state.customViews?.some((view) => view.name === 'Focus'), 'the deleted view is gone from tui.json')
    assert.equal(state.customViewId, null, 'no custom view is active after deleting the active one')
    assert.equal(state.transcriptView, 'stream', 'the view falls back to its base')
  }
  if (!/❯ Why does the pool respawn\?/.test(promptRow())) fail('after the delete the transcript is not back on STREAM')

  // ── a built-in edited in place, then reset to its defaults ──
  await press('v')
  await highlightView('builtin:stream')
  await press('e')
  if (!frame().includes('built-in view')) fail('e on STREAM did not open the built-in in the studio')
  await section('Messages')
  await press('j')
  await press('l')
  await press('s')
  await settle(400)
  if (!/› Why does the pool respawn\?/.test(promptRow())) fail('the edited STREAM does not draw its new markers')
  if ((stored() as { builtinViewEdits?: Record<string, Record<string, unknown>> }).builtinViewEdits?.stream?.promptMarker !== '›')
    fail('the STREAM edit is not stored')
  await press('v')
  if (!frame().includes('STREAM • ✓')) fail('the edited built-in is not marked in the v menu')
  await press('e')
  await press('x')
  if (!frame().includes('to its defaults?')) fail('x on a built-in did not offer to reset it')
  await press('x')
  await settle(400)
  if (!/❯ Why does the pool respawn\?/.test(promptRow())) fail('resetting STREAM did not bring its defaults back')
  if (Object.keys((stored() as { builtinViewEdits?: object }).builtinViewEdits ?? {}).length) fail('the reset left STREAM edits stored')

  // ── a Panels pin: this view hides the session rail ──
  await press('v')
  await press('c')
  // Composer: a square dock border; Scroll: no scrollbar.
  const dockRow = () =>
    frame()
      .split('\n')
      .find((row) => row.includes('To:')) ?? ''
  if (!dockRow().trimStart().startsWith('╭')) fail('the dock does not start rounded')
  await selectField('composerBorder')
  await press('l')
  if (!/Dock border\s+‹ square ›/.test(frame())) fail('Dock border did not cycle to square')
  if (!dockRow().trimStart().startsWith('┌')) fail('a square dock border did not reach the dock')
  await selectField('scrollbar')
  await press('l')
  await press('l')
  if (!/Scrollbar\s+‹ hidden ›/.test(frame())) fail('Scrollbar did not cycle to hidden')
  {
    const sb = setup.renderer.root.findDescendantById('transcript-scroll') as ScrollBoxRenderable
    if (sb.verticalScrollBar.visible) fail('a hidden scrollbar is still shown')
    await selectField('scrollbarStyle')
    await press('l')
    const locked = setup.renderer.root.findDescendantById('view-studio-field:scrollbarStyle')!
    await act(async () => {
      await setup.mockMouse.click(locked.x + 2, locked.y)
    })
    await settle()
    if (!frame().includes('Choose a visible Scrollbar.') || !/Scrollbar style\s+× Solid/.test(frame()))
      fail('disabled scrollbar style changed or lacked a reason')
    await selectField('scrollbar')
    await press('h')
    if (!/Scrollbar\s+‹ plain ›/.test(frame())) fail('Scrollbar did not cycle back to plain')
    assert.equal(sb.verticalScrollBar.visible, sb.scrollHeight > sb.viewport.height, 'the scrollbar follows overflow again')
  }
  // Tabs: numbered, then the underline style.
  await selectField('tabNumbers')
  await press('l')
  if (!/Numbered tabs\s+‹ on ›/.test(frame())) fail('Numbered tabs did not cycle on')
  if (!/1 Studio/.test(frame())) fail('numbered tabs did not number the strip')
  for (let i = 0; i < 3; i += 1) await press('k')
  await press('l')
  if (!/Tab style\s+‹ underline ›/.test(frame())) fail('Tab style did not cycle to underline')
  if (!frame().includes('━━━')) fail('the underline style did not rule the active tab')
  await section('Rail')
  await press('l')
  await press('l')
  if (!/Session rail\s+‹ hidden ›/.test(frame())) fail('Session rail did not cycle to hidden')
  if (setup.renderer.root.findDescendantById('session-rail')) fail('pinning the rail hidden did not hide it')
  // Content → Show: my prompts only (STREAM starts at "no system rows").
  await section('Content')
  await press('l')
  await press('l')
  if (!/Show\s+‹ my prompts only ›/.test(frame())) fail('Show did not cycle to prompts only')
  if (frame().includes('Only cwd and thinking')) fail('prompts only still draws replies')
  if (!frame().includes('Why does the pool respawn?')) fail('prompts only dropped the prompts')
  await pressEscape()
  await pressEscape()
  if (!setup.renderer.root.findDescendantById('session-rail')) fail('discarding the draft did not bring the rail back')

  // ── the mouse alone ──
  await press('v')
  await press('n')
  const at = (needle: string, last = false) => {
    const rows = frame().split('\n')
    const y = last ? rows.findLastIndex((row) => row.includes(needle)) : rows.findIndex((row) => row.includes(needle))
    if (y < 0) fail(`no "${needle}" on screen`)
    return { x: rows[y]!.indexOf(needle) + 1, y }
  }
  const click = async (needle: string, button = 0) => {
    const { x, y } = at(needle)
    await act(async () => {
      await setup.mockMouse.click(x, y, button as never)
    })
    await settle(200)
  }
  await click('Panels')
  if (!frame().includes('Borderless focus')) fail('Panels did not show focus controls')
  await click('Layout')
  if (!frame().includes('Density')) fail('clicking a section tab did not switch to it')
  await click('Density')
  if (!/Density\s+‹ comfortable ›/.test(frame())) fail('clicking a field did not cycle its value')
  await click('Density', 2)
  if (!/Density\s+‹ global ›/.test(frame())) fail('right-clicking a field did not cycle it back')
  await click(' esc ')
  if (studioOpen()) fail('the esc button did not close an unchanged new view')

  await press('v')
  if (!frame().includes('Nerd Font') || !frame().includes('Powerline')) fail('the bundled presets are missing from the view menu')
  const powerlineVisible = () => frame().split('\n')[0]?.includes(NERD_FONT_ICONS['powerline-end'])
  for (let i = 0; i < 18 && !powerlineVisible(); i += 1) {
    act(() => {
      setup.mockInput.pressArrow('down')
    })
    await settle(80)
  }
  if (!powerlineVisible()) fail('highlighting the Powerline preset did not style the live Omni Bar')
  await pressEnter()
  if (stored().customViewId !== 'view-studio.powerline') fail('the view menu did not select and persist the Powerline preset')
  if (!powerlineVisible()) fail('the Powerline style disappeared after selection')
  const strip = setup.renderer.root.findDescendantById('session-tabs')
  const stripRow = strip ? frame().split('\n')[strip.y] : undefined
  if (!stripRow?.includes(NERD_FONT_ICONS['powerline-start'])) fail('the Powerline preset did not style the live tab strip')
  const workspaceTabs = setup.renderer.root.findDescendantById('workspace-tabs')
  if (!workspaceTabs || !frame().split('\n')[workspaceTabs.y]?.includes(NERD_FONT_ICONS['powerline-start']))
    fail('the workspace switcher did not follow the session strip style')
  if (!frame().includes(`${NERD_FONT_ICONS['index-search']} Search sessions`)) fail('the rail did not inherit the icon set')
  await press('?')
  if (!frame().includes(`${NERD_FONT_ICONS['index-search']} type to filter`)) fail('popups did not inherit the icon set')
  await pressEscape()
  await press('v')
  await press('c')
  if (!studioOpen()) fail('the selected preset could not be cloned')
  await section('Tabs')
  const workspaceStyleIndex = VIEW_SPEC_FIELDS.filter((field) => field.section === 'Tabs').findIndex((field) => field.key === 'workspaceTabStyle')
  for (let i = 0; i < workspaceStyleIndex; i += 1) {
    act(() => {
      setup.mockInput.pressKey('j')
    })
    await settle(30)
  }
  for (let i = 0; i < 3; i += 1) await press('l')
  if (!frame().split('\n')[workspaceTabs!.y]?.includes(NERD_FONT_ICONS['bubble-start'])) fail('the workspace style override did not paint Bubbles')
  if (!frame().split('\n')[strip!.y]?.includes(NERD_FONT_ICONS['powerline-start'])) fail('the workspace style override changed the session tabs')
  await pressEscape()
  await pressEscape()

  // The Activity Log is a selectable preset with both a condensed overview and
  // individual tool and reasoning details in the real transcript reader.
  await press('v')
  for (let i = 0; i < 10 && !frame().includes('▶ ★ Activity Log'); i += 1) {
    act(() => {
      setup.mockInput.pressArrow('down')
    })
    await settle(80)
  }
  await pressEnter()
  if (stored().customViewId !== 'view-studio.activity-log') fail('Activity Log was not selected and persisted')
  if (!frame().includes('> Thanks.')) fail('the activity transcript did not use flat prompt markers')
  if (!/○ Thought for [^\n]+diagnostics look good/.test(frame())) fail('reasoning did not condense into one line')
  if (!frame().includes('● Explored 2 files') || !frame().includes('more actions (2 reads, 1 command)'))
    fail('completed activity did not batch into a counted preview')
  if (!frame().includes('Conversation compacted') || frame().includes('Context compaction completed.')) fail('the compaction event did not render as a divider')
  if (!frame().includes('● Edited 1 file (activity.ts)') || frame().includes('patched activity fixture'))
    fail('the collapsed edit did not summarize the filename')
  if (!frame().includes('× Bash · ERROR') || frame().includes('failure details belong')) fail('failed activity did not retain a compact error status')
  await act(async () => {
    setup.resize(150, 80)
  })
  await settle()
  await act(async () => {
    setup.mockInput.pressKey('o', { ctrl: true })
  })
  await settle()
  if (frame().includes('more actions') || !frame().includes('● Bash') || !frame().includes('└ diagnostic-2'))
    fail('expanding Activity Log did not show individual tools and their output')
  if (!frame().includes('▾ Thought for') || !frame().includes('Inspecting the fixture.')) fail('expanding Activity Log did not show the full reasoning')
  if (!frame().includes('failure details belong under the command')) fail('expanding Activity Log did not reveal error output')
  if (!frame().includes('▾ src/activity.ts') || !frame().includes('patched activity fixture')) fail('expanding Activity Log did not reveal the named patch')
  if (!frame().includes('Show all output') || frame().includes('long output 10')) fail('expanded command output was not bounded')
  await click('Show all output')
  if (!frame().includes('long output 10')) fail('Show all output did not reveal the remaining command output')
  await act(async () => {
    setup.mockInput.pressKey('o', { ctrl: true })
  })
  await settle()
  if (!frame().includes('more actions')) fail('folding Activity Log did not restore its bounded preview')
} finally {
  await act(async () => setup.renderer.destroy())
}
console.log(
  'View studio smoke passed: plugin settings, Activity Log expand/fold, icon widths, Nerd Font and Powerline previews and persistence, boot restore, clone, live markers and cursor, rename, save, discard, delete, built-in reset, chrome settings and mouse',
)
process.exit(0)
