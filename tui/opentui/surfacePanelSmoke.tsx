/** @jsxImportSource @opentui/react */
// Surface-panel smoke: mounts the real OpenTUI root, opens the right-hand
// surface panel with ⇧O, and drives the launcher's letter shortcuts. It covers
// the wiring tsc cannot — that the panel actually takes width out of the reader,
// that the launcher renders every surface, and that a picked surface mounts.
import React from 'react'
import { testRender, act } from './testRender'
import { mkdtempSync } from 'fs'
import { execFileSync } from 'child_process'
import { tmpdir } from 'os'
import path from 'path'

// Hermetic: state files resolve from process.cwd(). Import App AFTER chdir.
const repoRoot = process.cwd()
process.chdir(mkdtempSync(path.join(tmpdir(), 'brumby-surface-smoke-')))
// The Git surface needs a repository to show anything but its error.
execFileSync('git', ['init', '-q'])
const { default: OpenTuiApp } = await import('./App')

const setup = await testRender(<OpenTuiApp />, { width: 160, height: 44, kittyKeyboard: true })
const { captureCharFrame } = setup

const settle = async (ms = 600) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
  await act(async () => {
    await setup.flush()
  })
}

await settle(2500)

/** Locate a rendered label so the mouse assertions do not hard-code geometry. */
const locate = (frame: string, needle: string): { x: number; y: number } => {
  const lines = frame.split('\n')
  for (let y = 0; y < lines.length; y += 1) {
    const x = lines[y]!.indexOf(needle)
    if (x !== -1) return { x: x + 1, y }
  }
  throw new Error(`Could not locate "${needle}" in the frame:\n${frame}`)
}

const before = captureCharFrame()
if (!before || before.trim().length === 0) throw new Error('App rendered an empty frame')
if (before.includes('Open a surface')) throw new Error('Surface panel is visible before ⇧O')

// The task panel shares the full-height side-panel frame, including the rows
// below the transcript where the docked composer lives. The empty state (or, when a
// live agent on this machine has tasks running, the list) should use that tall area instead of sticking to its upper-left corner.
type FrameGeometry = { x: number; y: number; width: number; height: number }
act(() => {
  setup.mockInput.pressKey('T', { shift: true })
})
await settle(700)
const taskFrame = setup.renderer.root.findDescendantById('task-side-panel-frame') as unknown as FrameGeometry | null
const taskComposerFrame = setup.renderer.root.findDescendantById('composer-dock') as unknown as FrameGeometry | null
const taskPanel = captureCharFrame()
if (
  !taskFrame ||
  !taskComposerFrame ||
  !(taskPanel.includes('No tasks yet') || /tasks( ·)? +agents/.test(taskPanel)) ||
  !taskPanel.includes('= expand') ||
  taskFrame.height < 30 ||
  taskFrame.x < taskComposerFrame.x + taskComposerFrame.width ||
  taskFrame.y + taskFrame.height !== taskComposerFrame.y + taskComposerFrame.height
) {
  throw new Error(
    `Task panel does not sit beside the full-height composer or lost its centered empty state and shortcuts (panel=${taskFrame ? `${taskFrame.x},${taskFrame.y},${taskFrame.width},${taskFrame.height}` : 'missing'}; composer=${taskComposerFrame ? `${taskComposerFrame.x},${taskComposerFrame.y},${taskComposerFrame.width},${taskComposerFrame.height}` : 'missing'}):\n${taskPanel}`,
  )
}
const initialTaskWidth = taskFrame.width
act(() => {
  setup.mockInput.pressKey('+')
})
await settle(400)
const widerTaskFrame = setup.renderer.root.findDescendantById('task-side-panel-frame') as unknown as FrameGeometry | null
if (!widerTaskFrame || widerTaskFrame.width !== initialTaskWidth + 4) {
  throw new Error(`+ did not gradually widen the task panel:\n${captureCharFrame()}`)
}
act(() => {
  setup.mockInput.pressKey('-')
})
await settle(400)
const resetTaskFrame = setup.renderer.root.findDescendantById('task-side-panel-frame') as unknown as FrameGeometry | null
if (!resetTaskFrame || resetTaskFrame.width !== initialTaskWidth) {
  throw new Error(`- did not restore the task panel width:\n${captureCharFrame()}`)
}
act(() => {
  setup.mockInput.pressKey('=')
})
await settle(500)
const expandedTaskFrame = setup.renderer.root.findDescendantById('task-side-panel-frame') as unknown as FrameGeometry | null
if (!expandedTaskFrame || expandedTaskFrame.width <= initialTaskWidth) {
  throw new Error(`= did not expand the task panel:\n${captureCharFrame()}`)
}
act(() => {
  setup.mockInput.pressKey('=')
})
await settle(500)
const restoredTaskFrame = setup.renderer.root.findDescendantById('task-side-panel-frame') as unknown as FrameGeometry | null
if (!restoredTaskFrame || restoredTaskFrame.width !== initialTaskWidth) {
  throw new Error(`= did not restore the task panel width:\n${captureCharFrame()}`)
}
for (let step = 0; step < 1; step += 1) {
  act(() => {
    setup.mockInput.pressKey('T', { shift: true })
  })
  await settle(200)
}
act(() => {
  setup.mockInput.pressKey('T', { shift: true })
})
await settle(300)
if (setup.renderer.root.findDescendantById('task-side-panel-frame')) {
  throw new Error('⇧T did not return the task panel to its closed state')
}

act(() => {
  setup.mockInput.pressKey('O', { shift: true })
})
await settle(900)

const launcher = captureCharFrame()
for (const label of ['Open a surface', 'Browser', 'Terminal', 'Files', 'Diff', 'Pull request', 'Agents']) {
  if (!launcher.includes(label)) {
    throw new Error(`Surface launcher is missing "${label}":\n${launcher}`)
  }
}
if (!launcher.includes('esc leaves')) {
  throw new Error('Surface launcher is missing its key hint row')
}
const launcherPanelFrame = setup.renderer.root.findDescendantById('surface-panel-frame') as unknown as FrameGeometry | null
const launcherHintRow = launcher.split('\n').findIndex((line) => line.includes('= expands'))
if (!launcherPanelFrame || launcherHintRow < launcherPanelFrame.y + launcherPanelFrame.height - 4) {
  throw new Error(`Surface launcher shortcuts are not anchored above the panel footer:\n${launcher}`)
}
const initialLauncherWidth = launcherPanelFrame.width
act(() => {
  setup.mockInput.pressKey('+')
})
await settle(500)
const widenedLauncher = setup.renderer.root.findDescendantById('surface-panel-frame') as unknown as FrameGeometry | null
if (!widenedLauncher || widenedLauncher.width !== initialLauncherWidth + 4) {
  throw new Error(`+ did not gradually widen the panel by one step:\n${captureCharFrame()}`)
}
act(() => {
  setup.mockInput.pressKey('-')
})
await settle(500)
const restoredLauncher = setup.renderer.root.findDescendantById('surface-panel-frame') as unknown as FrameGeometry | null
if (!restoredLauncher || restoredLauncher.width !== initialLauncherWidth) {
  throw new Error(`- did not gradually restore the panel width:\n${captureCharFrame()}`)
}

// The message column should be one continuous frame down to the footer: the
// composer docks directly below the transcript at the same x/width, and its
// bottom lands on the same row as the full-height surface panel.
const transcriptFrame = (setup.renderer.root.findDescendantById('transcript-reader') ??
  setup.renderer.root.findDescendantById('window-area')) as unknown as FrameGeometry | null
const composerFrame = setup.renderer.root.findDescendantById('composer-dock') as unknown as FrameGeometry | null
const surfaceFrame = setup.renderer.root.findDescendantById('surface-panel-frame') as unknown as FrameGeometry | null
// Whatever sits between the two is the composer's status block (a non-default permission mode adds a
// two-row banner), which is read from the user's own settings: allow exactly the rows it reports.
const statusRowsBetween = composerFrame && transcriptFrame ? Math.max(0, composerFrame.y - (transcriptFrame.y + transcriptFrame.height)) : 0
if (statusRowsBetween > 2) throw new Error(`${statusRowsBetween} rows between the transcript and the composer; the status block is at most 2`)
if (
  !transcriptFrame ||
  !composerFrame ||
  !surfaceFrame ||
  transcriptFrame.x !== composerFrame.x ||
  transcriptFrame.width !== composerFrame.width ||
  transcriptFrame.x + transcriptFrame.width !== surfaceFrame.x ||
  composerFrame.y - (transcriptFrame.y + transcriptFrame.height) !== statusRowsBetween ||
  composerFrame.y + composerFrame.height !== surfaceFrame.y + surfaceFrame.height
) {
  throw new Error(`Surface panel does not sit beside the full-height composer or message frame geometry is misaligned:\n${launcher}`)
}
// The rail runs down beside the docked composer too; stopping at the reader
// left the dock's rows under it empty.
const railFrame = setup.renderer.root.findDescendantById('session-rail') as unknown as FrameGeometry | null
if (railFrame && railFrame.y + railFrame.height !== surfaceFrame.y + surfaceFrame.height) {
  throw new Error(
    `The session rail ends on row ${railFrame.y + railFrame.height}, not beside the composer (${surfaceFrame.y + surfaceFrame.height}):\n${launcher}`,
  )
}

// = expands the panel to everything the reader's minimum leaves, and back.
// Measured on the frame, not read from its title: a toast can be drawn over the title border.
const panelWidth = () => (setup.renderer.root.findDescendantById('surface-panel') as unknown as { width: number } | null)?.width ?? 0
const restoredWidth = panelWidth()
act(() => {
  setup.mockInput.pressKey('=')
})
await settle(700)
if (panelWidth() <= restoredWidth) throw new Error(`= did not expand the panel (${restoredWidth} → ${panelWidth()} columns)`)
act(() => {
  setup.mockInput.pressKey('=')
})
await settle(700)
if (panelWidth() !== restoredWidth) throw new Error(`= did not restore the panel width (${panelWidth()}, was ${restoredWidth})`)

// The launcher rows are clickable, not only keyable: a click opens the surface
// and takes panel focus, the same way clicking a split pane focuses it.
// The launcher's row (its shortcut letter first): the Omni bar has a "▤ Files" button of its own on row 0.
const filesCard = locate(launcher, 'F ▤ Files')
await act(async () => {
  await setup.mockMouse.click(filesCard.x, filesCard.y)
})
await settle(2000)
const clickedFiles = captureCharFrame()
if (clickedFiles.includes('Open a surface')) {
  throw new Error(`Clicking the Files launcher card did not open it:\n${clickedFiles}`)
}
// ⌃W closes it again so the keyboard path below starts from the launcher.
act(() => {
  setup.mockInput.pressKey('w', { ctrl: true })
})
await settle(700)

// D docks the git surface: the same popover the ⌃G overlay renders, filling
// the panel instead of the screen.
act(() => {
  setup.mockInput.pressKey('D')
})
await settle(2500)
const diff = captureCharFrame()
if (diff.includes('Open a surface')) throw new Error('Launcher still showing after picking Diff')
// By id: the Git browser's text changes with its layout (it now opens on the file tree).
if (!setup.renderer.root.findDescendantById('git-browser') && !setup.renderer.root.findDescendantById('git-browser-frame'))
  throw new Error(`Diff surface did not mount:\n${diff}`)
if (process.env.DUMP_FRAME === '1') {
  const lines = diff.split('\n')
  console.log(
    lines
      .map((line, index) => `${String(index).padStart(3)}|${line.slice(90)}`)
      .slice(-14)
      .join('\n'),
  )
  console.log('rows', lines.length)
}

// Search text owns panel shortcuts, and navigation avoids the tab-cycling chords.
const searchBarText = () => {
  const bar = setup.renderer.root.findDescendantById('git-diff-review-actions')
  if (!bar) throw new Error('Diff search controls are missing')
  return (
    captureCharFrame()
      .split('\n')
      [bar.y]?.slice(bar.x, bar.x + bar.width) ?? ''
  )
}
act(() => {
  setup.mockInput.pressKey('f', { ctrl: true })
})
await settle(100)
for (const char of ['p', 'O', '=', '<', '>']) {
  act(() => {
    setup.mockInput.pressKey(char, { shift: char === 'O' })
  })
  await settle(80)
}
if (!searchBarText().includes('pO=<>')) throw new Error(`Panel shortcuts stole search text:\n${captureCharFrame()}`)
act(() => {
  setup.mockInput.pressKey('g', { ctrl: true })
  setup.mockInput.pressKey('r', { ctrl: true })
})
await settle(100)
act(() => {
  setup.mockInput.pressKey('\x1b')
})
await settle(500)
if (searchBarText().includes('pO=<>')) throw new Error(`Escape did not clear docked diff search:\n${captureCharFrame()}`)

// ⌃T re-opens the launcher over the mounted surface so a second tab can be
// added, and both then live in the tab strip.
act(() => {
  setup.mockInput.pressKey('t', { ctrl: true })
})
await settle(600)
if (!captureCharFrame().includes('Open a surface')) {
  throw new Error('⌃T did not re-open the launcher over an open surface')
}
act(() => {
  setup.mockInput.pressKey('A')
})
await settle(1200)
const twoTabs = captureCharFrame()
if (!twoTabs.includes('Diff') || !twoTabs.includes('Agents')) {
  throw new Error(`Second tab did not join the strip:\n${twoTabs}`)
}
// Clicking a tab switches to it, and clicking its × closes it. Escape first, so
// the click also has to take focus back — a click on an unfocused panel must
// work, otherwise the mouse and the keyboard disagree about where focus is.
act(() => {
  setup.mockInput.pressKey('\x1b')
})
await settle(400)
const diffTab = locate(twoTabs, '± Diff')
await act(async () => {
  await setup.mockMouse.click(diffTab.x + 2, diffTab.y)
})
await settle(1500)
const backOnDiff = captureCharFrame()
if (!/Git|Status|Branches|Local Changes|\[Repo\]/.test(backOnDiff)) {
  throw new Error(`Clicking the Diff tab did not switch to it:\n${backOnDiff}`)
}
const diffClose = locate(backOnDiff, '± Diff')
await act(async () => {
  await setup.mockMouse.click(diffClose.x + '± Diff '.length, diffClose.y)
})
await settle(1200)
const afterClose = captureCharFrame()
if (/\[1\] Status/.test(afterClose)) {
  throw new Error(`Clicking × on the Diff tab did not close it:\n${afterClose}`)
}
act(() => {
  setup.mockInput.pressKey('w', { ctrl: true })
})
await settle(700)

// ⌃W closes it and returns to the launcher.
act(() => {
  setup.mockInput.pressKey('w', { ctrl: true })
})
await settle(700)
if (!captureCharFrame().includes('Open a surface')) {
  throw new Error('⌃W did not close the docked surface')
}

// F docks the file browser. Narrow panels drop the parent column rather than
// overflowing, so the listing and preview must both still be there.
act(() => {
  setup.mockInput.pressKey('F')
})
await settle(2000)
const files = captureCharFrame()
if (!/Files|items|Preview/.test(files)) throw new Error(`Files surface did not mount:\n${files}`)

// Tab belongs to the surface, not the panel: the file browser switches its own
// listing/preview panes with it. With a second tab open, a Tab that cycled the
// panel would swap the whole surface out — assert it does not.
act(() => {
  setup.mockInput.pressKey('t', { ctrl: true })
})
await settle(500)
act(() => {
  setup.mockInput.pressKey('A')
})
await settle(1200)
act(() => {
  setup.mockInput.pressKey('p', { ctrl: true })
})
await settle(1200)
const beforeTab = captureCharFrame()
if (!/items/.test(beforeTab)) throw new Error(`⌃P did not return to the file browser:\n${beforeTab}`)
act(() => {
  setup.mockInput.pressTab()
})
await settle(700)
const afterTab = captureCharFrame()
if (!/items/.test(afterTab)) {
  throw new Error(`Tab cycled the panel's tabs instead of the surface's panes:\n${afterTab}`)
}
act(() => {
  setup.mockInput.pressKey('w', { ctrl: true })
})
await settle(600)
act(() => {
  setup.mockInput.pressKey('w', { ctrl: true })
})
await settle(700)

// B opens the browser surface: a URL prompt, not the launcher.
act(() => {
  setup.mockInput.pressKey('B')
})
await settle(900)
const browser = captureCharFrame()
if (browser.includes('Open a surface')) throw new Error('Launcher still showing after picking Browser')
if (!browser.includes('URL, port, or preview')) throw new Error('Browser surface did not mount')

// Escape returns focus to the reader without closing the panel, so the
// transcript keys work again while the surface stays put.
act(() => {
  setup.mockInput.pressKey('\x1b')
})
await settle(500)
const afterEscape = captureCharFrame()
if (!afterEscape.includes('URL, port, or preview')) {
  throw new Error('Escape closed the surface instead of only blurring the panel')
}

// ⇧O refocuses, ⇧O again closes the panel entirely.
act(() => {
  setup.mockInput.pressKey('O', { shift: true })
})
await settle(400)
act(() => {
  setup.mockInput.pressKey('O', { shift: true })
})
await settle(600)
const closed = captureCharFrame()
if (closed.includes('URL, port, or preview')) throw new Error('⇧O did not close the surface panel')
const closedTranscriptFrame = (setup.renderer.root.findDescendantById('transcript-reader') ??
  setup.renderer.root.findDescendantById('window-area')) as unknown as FrameGeometry | null
const closedComposerFrame = setup.renderer.root.findDescendantById('composer-dock') as unknown as FrameGeometry | null
if (!closedTranscriptFrame || !closedComposerFrame || closedComposerFrame.y - (closedTranscriptFrame.y + closedTranscriptFrame.height) !== statusRowsBetween) {
  throw new Error(`Transcript left a blank row above the composer after the surface panel closed:\n${closed}`)
}

process.chdir(repoRoot)
console.log('surfacePanelSmoke: ok')
// Boot effects leave live timers (session polls, registry reconcile) — exit
// explicitly instead of waiting for them.
process.exit(0)
