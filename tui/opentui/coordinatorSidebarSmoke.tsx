/** @jsxImportSource @opentui/react */
// Coordinator sidebar tab smoke: seeds a real Coordinator run (lead + a
// teammate) directly through the external-protocol API — no live provider
// CLI needed — then mounts the full OpenTUI app and drives the `a` toggle,
// verifying shared-frame tabs, roster relationships and row navigation.
// Full-App-mounted smokes use console.error + process.exit(1) instead of
// throwing (matching coordSmoke.tsx) — the app's own live timers (session
// polls, heartbeats) keep the process alive past an uncaught throw.
import React from 'react'
import { testRender, act } from './testRender'
import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'

process.chdir(mkdtempSync(path.join(tmpdir(), 'brumby-coord-sidebar-smoke-')))
const explorer = process.env.COORDINATOR_EXPLORER_SMOKE === '1'
if (explorer) {
  mkdirSync('.brumby-data', { recursive: true })
  writeFileSync(
    '.brumby-data/tui.json',
    JSON.stringify({
      transcriptView: 'conversation',
      builtinViewEdits: { conversation: { railStyle: 'explorer', railSections: 'top' } },
    }),
  )
}
// Completing a task reads the checkout's baseline, so the run needs a repo.
for (const args of [
  ['init', '-q'],
  ['-c', 'user.email=smoke@example.com', '-c', 'user.name=smoke', 'commit', '-q', '--allow-empty', '-m', 'init'],
]) {
  execFileSync('git', args)
}

const coordination = await import('../../lib/agentCoordination')
const leadResult = await coordination.createExternalProtocolRun({
  prompt: 'Coordinator sidebar smoke run',
  provider: 'codex',
  baseCwd: process.cwd(),
  participantName: 'Sidebar Lead',
  maxAgents: 3,
})
const nova = (
  await coordination.joinExternalProtocolRun({
    runId: leadResult.participant.runId,
    provider: 'claude',
    cwd: process.cwd(),
    participantName: 'Sidebar Nova',
  })
).participant

// A second run, already stopped: a finished run with nobody waiting starts folded to its heading.
const finished = await coordination.createExternalProtocolRun({
  prompt: 'Finished smoke run',
  provider: 'codex',
  baseCwd: process.cwd(),
  participantName: 'Finished Lead',
  maxAgents: 1,
})
await coordination.stopProtocolRun(finished.participant.runId)

const { default: OpenTuiApp } = await import('./App')

const setup = await testRender(<OpenTuiApp />, { width: 120, height: 40, kittyKeyboard: true })
// Only the rail's columns: the reader beside it previews the newest real session, whose text can name anything.
const captureCharFrame = () =>
  setup
    .captureCharFrame()
    .split('\n')
    .map((line) => line.slice(0, 42))
    .join('\n')

await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 2500))
})

const sharedFrame = setup.renderer.root.findDescendantById('session-rail')!
const coordinatorTab = setup.renderer.root.findDescendantById(explorer ? 'rail-section:coordinator' : 'sidebar-tab:coordinator')!
await act(async () => {
  await setup.mockMouse.click(coordinatorTab.x + 1, coordinatorTab.y)
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 250))
})
const coordinatorRows = setup.renderer.root.findDescendantById('coordinator-sidebar-rows')!
if (
  setup.renderer.root.findDescendantById('session-rail') !== sharedFrame ||
  !coordinatorRows ||
  coordinatorRows.y + coordinatorRows.height > sharedFrame.y + sharedFrame.height - 1
) {
  console.error('Coordinator tab did not stay inside the shared sidebar border')
  process.exit(1)
}
let frame = captureCharFrame()
if (!frame.includes('COORDINATOR')) {
  console.error(`Clicking Coordinator did not switch the sidebar tab:\n${frame}`)
  process.exit(1)
}
if (!frame.includes('◆')) {
  console.error(`Coordinator tab did not render the lead glyph:\n${frame}`)
  process.exit(1)
}
if (!frame.includes('Sidebar Lead') || !frame.includes('Sidebar Nova')) {
  console.error(`Coordinator tab did not list both roster agents:\n${frame}`)
  process.exit(1)
}

// A local ledger mutation must refresh the visible sidebar from the change
// signal, without waiting for the 30s reconciliation poll.
let orion!: Awaited<ReturnType<typeof coordination.joinExternalProtocolRun>>['participant']
await act(async () => {
  orion = (
    await coordination.joinExternalProtocolRun({
      runId: leadResult.participant.runId,
      provider: 'pi',
      cwd: process.cwd(),
      participantName: 'Sidebar Orion',
    })
  ).participant
  await new Promise((resolve) => setTimeout(resolve, 100))
})
const pushDeadline = Date.now() + 1_000
while (Date.now() < pushDeadline && !captureCharFrame().includes('Sidebar Orion')) {
  await act(async () => {
    await setup.flush()
    await new Promise((resolve) => setTimeout(resolve, 50))
  })
}
frame = captureCharFrame()
const roster = frame.split('\n').filter((line) => /Sidebar (Lead|Nova|Orion)/.test(line))
if (roster.length !== 3 || !frame.includes(roster.join('\n'))) {
  console.error(`expected consecutive agent rows:\n${frame}`)
  process.exit(1)
}
if (!frame.includes('Sidebar Orion')) {
  console.error(`Coordinator sidebar did not react to the pushed run change:\n${frame}`)
  process.exit(1)
}

// j moves the selection off the lead row and onto the teammate row.
act(() => {
  setup.mockInput.pressKey('j')
})
await act(async () => {
  await setup.flush()
})
frame = captureCharFrame()
if (explorer) {
  if (
    !frame.includes('│ │ CX Sidebar Lead ◆') ||
    !frame.includes('│ │ ├─ CC Sidebar Nova') ||
    !frame.includes('│ │ └─ PI Sidebar Orion') ||
    !frame.includes('│ ▾ Coordinator')
  ) {
    console.error(`Explorer guides, provider badges or run missing:\n${frame}`)
    process.exit(1)
  }
} else if (!frame.includes('▎  ├─ Sidebar Nova')) {
  console.error(`j did not move the Coordinator selection onto the teammate row:\n${frame}`)
  process.exit(1)
}

// Herdr's Goto-picker states: Nova asks the lead a question (blocked on the
// user) and Orion finishes a task nobody has reviewed (done, not idle).
await act(async () => {
  await coordination.sendExternalProtocolMessage(nova, { to: 'lead', body: 'Strict or compatible parser?', replyRequired: true })
  const task = await coordination.createExternalProtocolTask(leadResult.participant, { assignTo: orion.agentId, title: 'Orion survey', detail: 'Report' })
  const taskId = task.task!.id
  await coordination.claimExternalProtocolTask(orion, taskId).catch(() => {})
  await coordination.completeExternalProtocolTask(orion, { taskId, summary: 'Survey done' })
})
async function settle(until: (frame: string) => boolean, what: string) {
  const deadline = Date.now() + 2_000
  while (Date.now() < deadline && !until(captureCharFrame())) {
    await act(async () => {
      await setup.flush()
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
  }
  const current = captureCharFrame()
  if (!until(current)) {
    console.error(`${what}:\n${current}`)
    process.exit(1)
  }
  return current
}
if (explorer) {
  frame = await settle((f) => /│ CC Sidebar Nova +!/.test(f) && /│ │ └─ PI Sidebar Orion.*✓/.test(f), 'missing explorer agent states')
  const rows = frame.split('\n')
  const blocked = rows.find((line) => line.includes('Sidebar Nova'))!
  const done = rows.find((line) => line.includes('Sidebar Orion'))!
  const heading = rows.find((line) => line.includes('NEEDS YOU'))
  const date = rows.find((line) => line.includes('▾ Today'))
  if (!heading || heading.indexOf('NEEDS YOU') !== date?.indexOf('▾') || blocked.indexOf('!') !== done.indexOf('✓')) {
    console.error(`Explorer status columns do not line up:\n${frame}`)
    process.exit(1)
  }
  console.log('Coordinator explorer smoke passed')
  process.exit(0)
}
// State rides the agent's own row, after its name: glyph, then what it is about.
frame = await settle(
  (f) => f.includes('Sidebar Nova ! needs') && f.includes('Sidebar Orion ✓'),
  'the rail did not mark a teammate waiting on the lead and one with an unreviewed result',
)
if (!/COORDINATOR · 2 runs─/.test(frame) || !/4 agents · !1 · ✓1/.test(frame)) {
  console.error(`the rail's title and bottom border did not count runs, blocked and unreviewed agents:\n${frame}`)
  process.exit(1)
}

// f cycles all → blocked → working → done → idle → all. Filtering to
// blocked keeps Nova (still selected) and drops Orion.
act(() => {
  setup.mockInput.pressKey('f')
})
frame = await settle((f) => f.includes('Needs you ▾') && f.includes('1 of 4 agents'), 'f did not switch the rail to the blocked filter')
if (!frame.includes('Sidebar Nova') || frame.includes('Sidebar Orion')) {
  console.error(`the blocked filter did not list exactly the blocked teammate:\n${frame}`)
  process.exit(1)
}
// Blocked counts stay in the header under any filter.
act(() => {
  setup.mockInput.pressKey('f')
})
frame = await settle((f) => f.includes('Working ▾') && f.includes('0 of 4 agents'), 'f did not advance to the working filter')
if (!frame.includes('!1')) {
  console.error(`a filter hid the count of agents waiting on the user:\n${frame}`)
  process.exit(1)
}
// Done: Nova's row is filtered out, so the selection must follow to Orion —
// Enter must never open a row the list no longer shows.
act(() => {
  setup.mockInput.pressKey('f')
})
frame = await settle((f) => f.includes('To review ▾') && f.includes('1 of 4 agents'), 'f did not advance to the done filter')
if (!frame.includes('▎  └─ Sidebar Orion') || frame.includes('Sidebar Nova')) {
  console.error(`the done filter did not list and select the teammate with a result:\n${frame}`)
  process.exit(1)
}
act(() => {
  setup.mockInput.pressKey('f')
})
await settle((f) => f.includes('Idle ▾') && f.includes('1 of 4 agents'), 'f did not advance to the idle filter')
act(() => {
  setup.mockInput.pressKey('f')
})
frame = await settle((f) => f.includes('All ▾') && f.includes(' 4 agents'), 'f did not wrap back to all')
if (!frame.includes('Sidebar Nova') || !frame.includes('Sidebar Orion')) {
  console.error(`the all filter did not list every agent again:\n${frame}`)
  process.exit(1)
}

// The run heading is the sessions rail's project header: sentence case, a rule to its agent count.
if (!/[●○!×✓·] \S[^\n]* ─+ 3 /.test(frame)) {
  console.error(`the run heading is not a ruled header with its agent count:\n${frame}`)
  process.exit(1)
}

// Nova is waiting on the user: lifted into NEEDS YOU at the top and out of its run's tree, so it is listed once.
if (!frame.includes('NEEDS YOU') || frame.split('Sidebar Nova').length !== 2 || frame.indexOf('NEEDS YOU') > frame.indexOf('Sidebar Lead')) {
  console.error(`the blocked teammate was not lifted into NEEDS YOU, once, above the runs:\n${frame}`)
  process.exit(1)
}
// Runs sit under the sessions rail's date buckets.
if (!/▾ Today\s+2/.test(frame)) {
  console.error(`the runs are not under a Today bucket:\n${frame}`)
  process.exit(1)
}
// The stopped run is folded to its heading; a click opens it and e puts every run back to its default.
if (frame.includes('Finished Lead') || !/▸ \S Finished smoke run/.test(frame)) {
  console.error(`the finished run did not start folded:\n${frame}`)
  process.exit(1)
}
{
  const heading = setup.renderer.root.findDescendantById(`sidebar:run:${finished.participant.runId}`)!
  await act(async () => {
    await setup.mockMouse.click(heading.x + 2, heading.y)
  })
}
frame = await settle((f) => f.includes('Finished Lead') && /▾ \S Finished smoke run/.test(f), 'clicking a folded run did not open it')
act(() => {
  setup.mockInput.pressKey('e')
})
frame = await settle((f) => !f.includes('Finished Lead'), 'e did not put the finished run back to folded')
act(() => {
  setup.mockInput.pressKey('e')
})
frame = await settle((f) => f.includes('Finished Lead'), 'e did not open every folded run')
act(() => {
  setup.mockInput.pressKey('e')
})
frame = await settle((f) => !f.includes('Finished Lead'), 'e did not restore the defaults')

// Walk past NEEDS YOU, collapse the only bucket, then reach the stopped run by keyboard.
const { getCoordinatorState } = await import('./coordinatorStore')
async function navigate(key: 'up' | 'down' | 'left' | 'right' | 'return' | 'g' | 'j' | 'k', expected: string) {
  await act(async () => {
    if (key === 'return') setup.mockInput.pressEnter()
    else if (key === 'g' || key === 'j' || key === 'k') setup.mockInput.pressKey(key)
    else setup.mockInput.pressArrow(key)
    await setup.flush()
  })
  const { selectedKey } = getCoordinatorState()
  if (!selectedKey?.startsWith(expected)) {
    console.error(`After ${key}, expected ${expected}, got ${selectedKey}\n${captureCharFrame()}`)
    process.exit(1)
  }
}
const activeKey = `run:${leadResult.participant.runId}`
const stoppedKey = `run:${finished.participant.runId}`
await navigate('g', 'needs:')
await navigate('down', 'date:Today')
await navigate('left', 'date:Today')
await settle((f) => f.includes('▸ Today') && !f.includes('Sidebar Lead'), 'left did not fold Today')
await navigate('return', 'date:Today')
const stoppedFirst = getCoordinatorState().entries.find((row) => row.type === 'run')?.key === stoppedKey
await navigate('right', stoppedFirst ? stoppedKey : activeKey)
if (!stoppedFirst) {
  await navigate('return', activeKey)
  await navigate('j', stoppedKey)
}
await navigate('right', stoppedKey)
await navigate('down', 'run-agent:')
await settle((f) => f.includes('▎  ◆ Finished Lead'), 'could not select the previously hidden lead')
await navigate('up', stoppedKey)
await navigate('left', stoppedKey)
await navigate(stoppedFirst ? 'j' : 'k', activeKey)
if (!stoppedFirst) await navigate('return', activeKey)
await navigate('right', 'run-agent:')
await navigate('left', activeKey)
await navigate('k', stoppedFirst ? stoppedKey : 'date:Today')

// / searches agents by name or task; Esc clears it and lists everyone again.
act(() => {
  setup.mockInput.pressKey('/')
})
await act(async () => {
  await setup.flush()
})
await act(async () => {
  await setup.mockInput.typeText('orion')
})
frame = await settle(
  (f) => f.includes('Sidebar Orion') && !f.includes('Sidebar Nova') && f.includes('1 of 4 agents'),
  'search did not narrow the rail to the matching agent',
)
act(() => {
  setup.mockInput.pressEscape()
})
frame = await settle((f) => f.includes('Sidebar Nova') && f.includes('Sidebar Orion'), 'Esc did not clear the coordinator search')

act(() => {
  setup.mockInput.pressKey('a')
})
await act(async () => {
  await setup.flush()
  await new Promise((resolve) => setTimeout(resolve, 100))
})
frame = captureCharFrame()
if (!frame.includes('SESSIONS')) {
  console.error(`'a' did not switch back to the Sessions tab:\n${frame}`)
  process.exit(1)
}

console.log('Coordinator sidebar tab smoke passed')
process.exit(0)
