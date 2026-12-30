/** @jsxImportSource @opentui/react */
// Full-app smoke: mounts the real OpenTUI root under the test renderer, lets
// the boot effects settle (theme/provider/session load, running-registry
// poll), and asserts a frame actually rendered. Catches runtime wiring errors
// that the component-level smokes and tsc can't — it exercises the same code
// path `npm run tui` boots, minus the terminal.
import React from 'react'
import { testRender, act } from './testRender'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync, realpathSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'

// Hermetic: state files resolve from process.cwd(), so run against a temp
// data dir rather than the user's real preferences. Import App AFTER chdir.
const repoPlaybooks = path.join(process.cwd(), '.brumby', 'playbooks')
process.chdir(mkdtempSync(path.join(tmpdir(), 'brumby-app-smoke-')))
// The workflow launcher lists the session's repository's playbooks; give it the repository's own.
mkdirSync(path.join('.brumby', 'playbooks'), { recursive: true })
for (const file of readdirSync(repoPlaybooks)) if (file.endsWith('.json')) copyFileSync(path.join(repoPlaybooks, file), path.join('.brumby', 'playbooks', file))
// Windows (and so fullscreen) need a session: seed one in a private Claude store.
{
  const configDir = mkdtempSync(path.join(tmpdir(), 'brumby-app-smoke-claude-'))
  process.env.CLAUDE_CONFIG_DIR = configDir
  const cwd = realpathSync(process.cwd())
  const projectDir = path.join(configDir, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(projectDir, { recursive: true })
  const at = new Date().toISOString()
  const base = { cwd, sessionId: '11111111-2222-4333-8444-555555555555', version: '2.1.0', gitBranch: 'main', userType: 'external' }
  writeFileSync(
    path.join(projectDir, `${base.sessionId}.jsonl`),
    [
      {
        ...base,
        type: 'user',
        uuid: 'a0000000-0000-4000-8000-000000000001',
        parentUuid: null,
        timestamp: at,
        message: { role: 'user', content: 'seed prompt' },
      },
      {
        ...base,
        type: 'assistant',
        uuid: 'a0000000-0000-4000-8000-000000000002',
        parentUuid: 'a0000000-0000-4000-8000-000000000001',
        timestamp: at,
        message: { role: 'assistant', model: 'claude-sonnet-4-5', content: [{ type: 'text', text: 'seed reply' }] },
      },
    ]
      .map((record) => JSON.stringify(record))
      .join('\n') + '\n',
  )
}
const { default: OpenTuiApp } = await import('./App')
const { chordHintText, COMMAND_CHORD_MAP, SPLIT_CHORD_MAP } = await import('./chordHelp')

const setup = await testRender(<OpenTuiApp />, {
  width: 120,
  height: 40,
  // Preserve distinct Ctrl+Shift chords so the smoke exercises the same
  // Agent Operations shortcuts as a modern terminal.
  kittyKeyboard: true,
})
const { captureCharFrame, captureSpans } = setup

await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 2500))
})

const frame = captureCharFrame()
// The dock node, not its title: the title names a target once one is
// selected, and the live-turn registry is machine-wide, so a frame can show a
// transcript (this repository's own) that mentions the word.
const hasDock = (_frame: string) => {
  type Node = { visible?: boolean; height?: number; parent?: Node | null }
  const dock = setup.renderer.root.findDescendantById('composer-dock') as unknown as Node | null
  if (!dock || !dock.height) return false
  for (let node: Node | null = dock; node; node = node.parent ?? null) if (node.visible === false) return false
  return true
}
if (!frame || frame.trim().length === 0) {
  throw new Error('Full app rendered an empty frame')
}
if (!hasDock(frame)) {
  throw new Error('Full app frame missing the composer dock')
}
const initialSpans = captureSpans().lines.flatMap((line) => line.spans)
const sessionHeaderSpan = initialSpans.find((span) => span.text.includes('SESSION'))
const configuredProvider = ['all', 'codex', 'opencode', 'copilot', 'pi', 'lmstudio'].includes(process.env.BRUMBY_PROVIDER ?? '')
  ? process.env.BRUMBY_PROVIDER!
  : 'claude'
const providerBadgeLabel = configuredProvider.toUpperCase()
// The badge is a menu button now (" CLAUDE ▾ "): its label, a caret, and a cell of padding each side.
const providerBadgeText = ` ${providerBadgeLabel} ▾ `
const providerBadgeSpan = initialSpans.find((span) => span.text === providerBadgeText)
const providerBadgeRenderable = setup.renderer.root.findDescendantById('sidebar-provider-badge')
if (
  !sessionHeaderSpan ||
  !providerBadgeSpan ||
  providerBadgeRenderable?.width !== providerBadgeText.length ||
  sessionHeaderSpan.bg.toString() === providerBadgeSpan.bg.toString()
) {
  throw new Error('Session header provider badge is missing its compact distinctive background')
}

// The root command palette doubles as the discoverable hotkey guide. Verify it
// advertises the portable alias for a command whose direct Ctrl+Shift chord is
// unavailable in legacy/raw terminal protocols.
act(() => {
  setup.mockInput.pressKey('?')
})
await act(async () => {
  await setup.flush()
})
// The command array and category-grouped render order must stay identical.
// Eleven moves reaches the second Transcript command; a mismatch used to jump
// the highlight ahead to the later Session group instead.
for (let index = 0; index < 11; index += 1) {
  act(() => {
    setup.mockInput.pressArrow('down')
  })
  await act(async () => {
    await setup.flush()
  })
}
const orderedPaletteFrame = captureCharFrame()
if (!orderedPaletteFrame.includes('▎Previous search match')) {
  throw new Error(`Command palette keyboard navigation diverged from its visible category order:\n${orderedPaletteFrame}`)
}
for (const key of 'coordinated') {
  act(() => {
    setup.mockInput.pressKey(key)
  })
  await act(async () => {
    await setup.flush()
  })
}
const shortcutPaletteFrame = captureCharFrame()
if (!shortcutPaletteFrame.includes('Start coordinated run') || !shortcutPaletteFrame.includes('⌃K n / ⌃⇧N')) {
  throw new Error(`Command palette did not advertise the portable coordinated-run shortcut:\n${shortcutPaletteFrame}`)
}
act(() => {
  setup.mockInput.pressEscape()
})
await act(async () => {
  await setup.flush()
})

// Shift+Z is the TUI equivalent of the web transcript fullscreen experience: it
// keeps the reader and composer, replaces the ordinary header with one compact
// restore affordance, and hides the surrounding app chrome. Composer visibility
// remains independently toggleable while fullscreen is active.
act(() => {
  setup.mockInput.pressKey('z', { shift: true })
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 100))
})
let fullscreenFrame = captureCharFrame()
if (!fullscreenFrame.includes('⇧Z exit fullscreen')) {
  throw new Error(`Shift+Z did not expose the fullscreen restore affordance:\n${fullscreenFrame}`)
}
if (fullscreenFrame.includes('j/k move') || fullscreenFrame.includes('SESSIONS') || fullscreenFrame.includes('● LIVE')) {
  throw new Error(`Fullscreen left non-essential app chrome visible:\n${fullscreenFrame}`)
}
const fullscreenReader = setup.renderer.root.findDescendantById('transcript-reader') as unknown as { border: boolean | string[]; width: number } | null
const fullscreenComposer = setup.renderer.root.findDescendantById('composer-dock') as unknown as { border: boolean | string[] } | null
const fullscreenRows = fullscreenFrame.split('\n')
if (
  !fullscreenReader ||
  !Array.isArray(fullscreenReader.border) ||
  fullscreenReader.border.length !== 0 ||
  fullscreenReader.width !== 120 ||
  !fullscreenComposer ||
  !Array.isArray(fullscreenComposer.border) ||
  fullscreenComposer.border.length !== 0 ||
  fullscreenRows[0]?.startsWith('┌') ||
  fullscreenRows[1]?.startsWith('│')
) {
  throw new Error(`Fullscreen did not remove the edge frames or return their width to the transcript:\n${fullscreenFrame}`)
}

act(() => {
  setup.mockInput.pressKey('e', { shift: true })
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 100))
})
fullscreenFrame = captureCharFrame()
if (hasDock(fullscreenFrame) || !fullscreenFrame.includes('⇧Z exit fullscreen')) {
  throw new Error(`Shift+E did not minimize the composer independently in fullscreen:\n${fullscreenFrame}`)
}
act(() => {
  setup.mockInput.pressKey('e', { shift: true })
  setup.mockInput.pressKey('z', { shift: true })
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 100))
})
const restoredFullscreenFrame = captureCharFrame()
if (restoredFullscreenFrame.includes('⇧Z exit fullscreen') || !hasDock(restoredFullscreenFrame)) {
  throw new Error(`Shift+Z did not restore normal chrome and composer state:\n${restoredFullscreenFrame}`)
}

// The fullscreen toggle must also restore the app while the composer owns the
// keyboard; Esc only leaves the composer and keeps fullscreen active.
act(() => {
  setup.mockInput.pressKey('z', { shift: true })
})
await act(async () => {
  await setup.flush()
})
act(() => {
  setup.mockInput.pressKey('c')
})
await act(async () => {
  await setup.flush()
})
act(() => {
  setup.mockInput.pressEscape()
})
await act(async () => {
  await setup.flush()
})
const escapedComposerFrame = captureCharFrame()
if (!escapedComposerFrame.includes('⇧Z exit fullscreen')) {
  throw new Error(`Esc unexpectedly restored normal chrome from fullscreen:\n${escapedComposerFrame}`)
}
act(() => {
  setup.mockInput.pressKey('c')
})
await act(async () => {
  await setup.flush()
})
act(() => {
  setup.mockInput.pressKey('z', { shift: true })
})
await act(async () => {
  await setup.flush()
})
const shiftZRestoredFrame = captureCharFrame()
if (shiftZRestoredFrame.includes('⇧Z exit fullscreen') || !shiftZRestoredFrame.includes('SESSIONS')) {
  throw new Error(`Shift+Z did not restore normal chrome while the composer was active:\n${shiftZRestoredFrame}`)
}
act(() => {
  setup.mockInput.pressEscape()
})
await act(async () => {
  await setup.flush()
})
// With a session open the composer may already be closed, and Esc then asks to exit.
if (captureCharFrame().includes('EXIT BRUMBY?')) {
  act(() => {
    setup.mockInput.pressEscape()
  })
  await act(async () => {
    await setup.flush()
  })
}

// New agent session: Shift+N opens the folder/provider picker modal (rather
// than immediately creating a session in the viewed workspace). Assert the
// modal renders both choosable rows, then Esc restores the reader so the
// split-chord test below runs from a clean root state.
act(() => {
  setup.mockInput.pressKey('N', { shift: true })
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 150))
})
const newSessionFrame = captureCharFrame()
if (!newSessionFrame.includes('New agent session')) {
  throw new Error(`Shift+N did not open the New agent session modal:\n${newSessionFrame}`)
}
if (!newSessionFrame.includes('Folder') || !newSessionFrame.includes('Provider')) {
  throw new Error(`New agent session modal is missing the folder/provider rows:\n${newSessionFrame}`)
}
act(() => {
  setup.mockInput.pressEscape()
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 100))
})
const afterCloseFrame = captureCharFrame()
if (afterCloseFrame.includes('New agent session')) {
  throw new Error(`Esc did not close the New agent session modal:\n${afterCloseFrame}`)
}

// Cross-session messaging has its own global popover. It must open from the
// root shortcut even when no session exists in this hermetic workspace, and
// keep the empty state actionable rather than falling through to the reader.
act(() => {
  setup.mockInput.pressKey('M', { shift: true })
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 250))
})
const messagingFrame = captureCharFrame()
if (!messagingFrame.includes('Cross-session messaging')) {
  throw new Error(`Shift+M did not open cross-session messaging:\n${messagingFrame}`)
}
if (!messagingFrame.includes('reachable') || !messagingFrame.includes('message')) {
  throw new Error(`Cross-session messaging popover is missing discovery/composer UI:\n${messagingFrame}`)
}
act(() => {
  setup.mockInput.pressEscape()
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 100))
})

// The project editor is a first-class root overlay. Verify the portable Ctrl+E
// launcher and that its own Ctrl+Q command returns keyboard ownership to App.
act(() => {
  setup.mockInput.pressKey('e', { ctrl: true })
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 250))
})
const editorFrame = captureCharFrame()
if (!editorFrame.includes('EDITOR') || !editorFrame.includes('EXPLORER') || !editorFrame.includes('^P open')) {
  throw new Error(`Ctrl+E did not open the project editor:\n${editorFrame}`)
}
act(() => {
  setup.mockInput.pressKey('q', { ctrl: true })
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 100))
})
if (captureCharFrame().includes(' EDITOR')) {
  throw new Error('Ctrl+Q did not close the project editor')
}

// Split transcript panes ride a tmux-style prefix: ⌃B arms the chord (the
// status bar becomes the chord legend), then `%` runs the split — which must
// refuse here rather than mount an empty pane, since no second tab is open.
act(() => {
  setup.mockInput.pressKey('b', { ctrl: true })
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 100))
})
const chordFrame = captureCharFrame()
// Derived from the chord table rather than pinned as a literal: a hand-written
// copy here is one more place the hint can drift out of agreement with the
// dispatcher, which is what chordHelp.ts exists to prevent.
const armedHint = chordHintText(SPLIT_CHORD_MAP).split('  ')[0]!
if (!chordFrame.includes(armedHint)) {
  throw new Error(`Ctrl+B did not arm the split chord (expected ${armedHint}):\n${chordFrame}`)
}

act(() => {
  setup.mockInput.pressKey('%')
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 200))
})
const splitFrame = captureCharFrame()
// With one tab the command asks for another; a window too narrow to divide says so instead.
if (!splitFrame.includes('Open another tab to split') && !splitFrame.includes('too narrow to split')) {
  throw new Error(`Ctrl+B % did not run the split transcript command:\n${splitFrame}`)
}

// Exercise the portable root command chord and overlay hand-off. Ctrl+K then A
// must work even when a terminal cannot distinguish Ctrl+Shift+A from Ctrl+A.
// This is intentionally App-level: the CoordinationPopover smoke also covers
// `n`, but it cannot prove the board closes and the New Workflow launcher.
act(() => {
  setup.mockInput.pressKey('k', { ctrl: true })
})
await act(async () => {
  await setup.flush()
})
const commandChordFrame = captureCharFrame()
const commandHint = chordHintText(COMMAND_CHORD_MAP).split('  ')[0]!
if (!commandChordFrame.includes(commandHint)) {
  throw new Error(`Ctrl+K did not expose the portable command chord (expected ${commandHint}):\n${commandChordFrame}`)
}
// Teammate alerts reach the user only if the root subscribed to them. The
// delivery rules and the store's emission are tested directly; this is the one
// link nothing else covers, and dropping it changes no frame.
{
  const { interactiveCoordinatorNotificationListeners } = await import('./interactiveCoordinatorStore')
  if (interactiveCoordinatorNotificationListeners() < 1) {
    throw new Error('the root did not subscribe to teammate alerts')
  }
}
// ⌃K t is the session-scoped half of the same chord: the Teammates panel is a
// property of the open conversation, where `a` is every run. With no session
// selected it says so rather than opening over nothing — either answer proves
// the chord reached the dispatcher, which is what this is here to pin.
act(() => {
  setup.mockInput.pressKey('t')
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 250))
})
const teammatesFrame = captureCharFrame()
if (!teammatesFrame.includes('Teammates') && !teammatesFrame.includes('before giving it teammates')) {
  throw new Error(`Ctrl+K T did not reach the Teammates command:\n${teammatesFrame}`)
}
// The panel owns every keystroke while it is up, so it has to be dismissed
// before the next chord — a ⌃K sent into it would be swallowed, not re-armed.
act(() => {
  setup.mockInput.pressKey('\x1b')
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 250))
})
if (captureCharFrame().includes('─ Teammates ─')) {
  throw new Error(`Escape did not close the Teammates panel:\n${captureCharFrame()}`)
}
act(() => {
  setup.mockInput.pressKey('k', { ctrl: true })
})
await act(async () => {
  await setup.flush()
})

act(() => {
  setup.mockInput.pressKey('a')
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 200))
})
let coordinationFrame = captureCharFrame()
if (!coordinationFrame.includes('AGENT CONTROL CENTER')) {
  throw new Error(`Ctrl+K A did not open Agent Operations:\n${coordinationFrame}`)
}

act(() => {
  setup.mockInput.pressKey('n')
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 350))
})
coordinationFrame = captureCharFrame()
if (!coordinationFrame.includes('NEW WORKFLOW')) {
  throw new Error(`N from Agent Operations did not open New Workflow:\n${coordinationFrame}`)
}
if (!coordinationFrame.includes('Use separate teammate checkouts')) {
  throw new Error(`New Workflow is missing the optional worktree control:\n${coordinationFrame}`)
}
// The playbook list loads after the modal opens. It holds the repository's own plus
// whatever bundled plugins install (pstack, the Matt Pocock skills).
const playbookCount = (frame: string) => Number(/(\d+) available/.exec(frame)?.[1] ?? 0)
for (let attempt = 0; attempt < 20 && playbookCount(coordinationFrame) < 1; attempt++) {
  await act(async () => {
    await setup.flush()
    await new Promise((resolve) => setTimeout(resolve, 150))
  })
  coordinationFrame = captureCharFrame()
}
if (playbookCount(coordinationFrame) < 1) {
  throw new Error(`New Workflow did not expose the saved playbook selector:\n${coordinationFrame}`)
}
if (!coordinationFrame.includes('Autonomy') || !coordinationFrame.includes('Judgment review')) {
  throw new Error(`New Workflow did not expose autonomy and judgment review controls:\n${coordinationFrame}`)
}
if (
  !coordinationFrame.includes('Acceptance checks') ||
  !coordinationFrame.includes('Non-goals') ||
  !coordinationFrame.includes('Manual QA') ||
  !coordinationFrame.includes('Escalation')
) {
  throw new Error(`New Workflow did not expose the acceptance contract controls:\n${coordinationFrame}`)
}
if (!coordinationFrame.includes('Tokens') || !coordinationFrame.includes('Minutes')) {
  throw new Error(`New Workflow did not expose token and duration budgets:\n${coordinationFrame}`)
}

// Prompt -> contract fields -> playbook. Select the first playbook, then move into its
// argument field and assert spaces remain spaces (a one-row bottom border once
// rendered through them as hyphens).
for (let index = 0; index < 5; index += 1) {
  act(() => {
    setup.mockInput.pressTab()
  })
  await act(async () => {
    await setup.flush()
  })
}
act(() => {
  setup.mockInput.pressArrow('right')
})
await act(async () => {
  await setup.flush()
})
act(() => {
  setup.mockInput.pressTab()
})
await act(async () => {
  await setup.flush()
})
coordinationFrame = captureCharFrame()
if (!coordinationFrame.includes('What to audit') || coordinationFrame.includes('What-to-audit')) {
  throw new Error(`Playbook argument input rendered spaces incorrectly:\n${coordinationFrame}`)
}

// The provider pool uses checkboxes for membership and a separate, strongly
// marked cursor for Left/Right navigation.
for (let index = 0; index < 2; index += 1) {
  act(() => {
    setup.mockInput.pressTab()
  })
  await act(async () => {
    await setup.flush()
  })
}
coordinationFrame = captureCharFrame()
// A narrow form draws membership as ●/○ instead of [x]/[ ]; the cursor is marked either way.
if (!coordinationFrame.includes('›[x]CLAUDE‹') && !coordinationFrame.includes('›●CLAUDE‹')) {
  throw new Error(`Provider pool did not mark its keyboard cursor:\n${coordinationFrame}`)
}
act(() => {
  setup.mockInput.pressArrow('right')
})
await act(async () => {
  await setup.flush()
})
coordinationFrame = captureCharFrame()
if (!coordinationFrame.includes('›[ ]CODEX‹') && !coordinationFrame.includes('›○CODEX‹')) {
  throw new Error(`Provider pool cursor did not move independently of membership:\n${coordinationFrame}`)
}

// Return to the playbook row. Opening the manager proves the launcher hands
// keyboard ownership to the CRUD surface.
for (let index = 0; index < 3; index += 1) {
  act(() => {
    setup.mockInput.pressTab({ shift: true })
  })
  await act(async () => {
    await setup.flush()
  })
}
act(() => {
  setup.mockInput.pressKey('m')
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 250))
})
coordinationFrame = captureCharFrame()
if (!coordinationFrame.includes('PLAYBOOK MANAGER') || !coordinationFrame.includes('audit')) {
  throw new Error(`New Workflow did not open the playbook manager:\n${coordinationFrame}`)
}
act(() => {
  setup.mockInput.pressKey('n')
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 150))
})
coordinationFrame = captureCharFrame()
if (!coordinationFrame.includes('PLAYBOOK SETTINGS') || !coordinationFrame.includes('WORKFLOW STRUCTURE') || !coordinationFrame.includes('Task instructions')) {
  throw new Error(`New playbook did not open the structured editor:\n${coordinationFrame}`)
}
if (coordinationFrame.includes('"name": "new-playbook"')) {
  throw new Error(`New playbook unexpectedly exposed the raw JSON editor:\n${coordinationFrame}`)
}
if (!coordinationFrame.includes('Describe when this workflow should be used') || coordinationFrame.includes('Describe-when-this-workflow')) {
  throw new Error(`Structured playbook fields rendered spaces incorrectly:\n${coordinationFrame}`)
}
act(() => {
  setup.mockInput.pressArrow('left')
})
await act(async () => {
  await setup.mockInput.typeText('x')
  await setup.flush()
})
coordinationFrame = captureCharFrame()
if (!coordinationFrame.includes('new-playbooxk')) {
  throw new Error(`Left arrow did not move within the structured text field:\n${coordinationFrame}`)
}
act(() => {
  setup.mockInput.pressArrow('right')
})
await act(async () => {
  await setup.mockInput.typeText('y')
  await setup.flush()
})
coordinationFrame = captureCharFrame()
if (!coordinationFrame.includes('new-playbooxky')) {
  throw new Error(`Right arrow did not move within the structured text field:\n${coordinationFrame}`)
}
act(() => {
  setup.mockInput.pressTab()
})
await act(async () => {
  await setup.flush()
})
act(() => {
  setup.mockInput.pressKey('END')
  setup.mockInput.pressEnter()
})
await act(async () => {
  await setup.mockInput.typeText('Second line')
  await setup.flush()
})
coordinationFrame = captureCharFrame()
if (!coordinationFrame.includes('Second line') || !coordinationFrame.includes('Enter newline')) {
  throw new Error(`Structured description did not support multiline editing:\n${coordinationFrame}`)
}

// A tall editor must scroll inside its frame rather than paint its hints over
// the app footer. Tab all the way to the last field to prove it stays usable.
const playbookFrame = setup.renderer.root.findDescendantById('playbook-manager')
const playbookFooter = setup.renderer.root.findDescendantById('playbook-manager-footer')
if (!playbookFrame || !playbookFooter || playbookFooter.y + playbookFooter.height >= playbookFrame.y + playbookFrame.height) {
  throw new Error('Playbook footer escaped its dialog frame')
}
for (let index = 0; index < 19; index += 1) {
  act(() => {
    setup.mockInput.pressTab()
  })
  await act(async () => {
    await setup.flush()
  })
}
await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 100))
  await setup.flush()
})
const verificationField = setup.renderer.root.findDescendantById('playbook-field:taskVerify')
if (!verificationField || verificationField.y < playbookFrame.y + 4 || verificationField.y + verificationField.height > playbookFooter.y) {
  throw new Error(`Last playbook field did not scroll into view:\n${captureCharFrame()}`)
}

console.log('Full App smoke render, playbook manager launch, Agent Operations N launch, Teammates panel, and split chord passed')
// Boot effects leave live timers (session polls, registry reconcile) — exit
// explicitly instead of waiting for them.
process.exit(0)
