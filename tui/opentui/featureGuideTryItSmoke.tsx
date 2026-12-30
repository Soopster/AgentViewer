/** @jsxImportSource @opentui/react */
// "Try it" in What's new in Brumby, through the real App: a plugin command
// opens its surface (the guide must not close it again on the way out), and a
// host palette command runs too. Each case boots its own App.
import React from 'react'
import { testRender, act } from './testRender'
import { mkdirSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'

const cwd = mkdtempSync(path.join(tmpdir(), 'brumby-feature-guide-try-'))
mkdirSync(path.join(cwd, '.brumby-data'))
writeFileSync(path.join(cwd, '.brumby-data', 'tui.json'), JSON.stringify({ theme: 'dark' }))
// No sessions: the commands tried here must not reach one of the user's.
process.env.CLAUDE_CONFIG_DIR = path.join(cwd, 'claude')
process.chdir(cwd)

const { default: OpenTuiApp } = await import('./App')
const fail = (message: string): never => {
  console.error(message)
  process.exit(1)
}

const setup = await testRender(<OpenTuiApp />, { width: 140, height: 44, kittyKeyboard: true })
const settle = async (ms = 300) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
  await act(async () => {
    await setup.flush()
  })
}
const type = async (text: string) => {
  for (const ch of text)
    act(() => {
      setup.mockInput.pressKey(ch)
    })
  await settle(60)
}

/** Wait for the frame to say something, and no longer than it takes: the sweep below runs every command. */
const until = async (done: () => boolean, ms = 3000) => {
  for (const end = Date.now() + ms; !done() && Date.now() < end;) await settle(50)
}
// The panel's own title: its feature count reads differently once a search narrows it.
const guideOpen = () => setup.captureCharFrame().includes("What's new in Brumby ─")
/** Search the guide, then walk the matches to the feature with this title: a newer one may mention it. */
const pick = async (search: string, title: string) => {
  await type('/')
  await type(search)
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle(60)
  // The detail pane opens with the title on a row of its own, which it wraps when long: the whole
  // of a short one has to match, because one title can start another.
  const shown = () =>
    setup
      .captureCharFrame()
      .split('\n')
      .some((row) => {
        const at = row.indexOf(`│${title.slice(0, 60).trimEnd()}`)
        return at >= 0 && (title.length > 60 || /^\s{2}/.test(row.slice(at + 1 + title.length)))
      })
  for (let step = 0; step < 30 && !shown(); step += 1) {
    act(() => {
      setup.mockInput.pressKey('j')
    })
    await settle(80)
  }
  if (!shown()) fail(`the guide never showed "${title}":\n${setup.captureCharFrame()}`)
}

await settle(2500)
// [search typed into the guide, the feature's title, text only the opened surface shows, what it is]
const CASES: [string, string, string, string][] = [
  ['focus mode', 'Focus Mode', 'Not focusing', 'a plugin command (Focus Mode) opens its surface and the guide does not close it again'],
  ['oled', 'OLED themes and rounded borders', 'Search themes', 'a host palette command (the theme menu) runs'],
]
for (const [search, title, expected, what] of CASES) {
  act(() => {
    setup.mockInput.pressKey('?')
  })
  await settle(400)
  await type('latest features and how to use them')
  act(() => {
    setup.mockInput.pressEnter()
  })
  await settle(1500)
  if (!guideOpen()) fail(`the guide did not open:\n${setup.captureCharFrame()}`)
  await pick(search, title)
  if (setup.captureCharFrame().includes(expected)) fail(`"${expected}" was on screen before Try it, so the case proves nothing`)
  await type('o')
  await settle(1200)
  const frame = setup.captureCharFrame()
  if (guideOpen()) fail(`the guide stayed open after Try it (${search}):\n${frame}`)
  if (!frame.includes(expected)) fail(`Try it did not work: ${what}\n${frame}`)
  act(() => {
    setup.mockInput.pressEscape()
  })
  await settle(600)
}
// Every entry's command must be one the App can run: the guide closes and no
// "not available" notice appears. new-scratch is skipped: it creates a session.
const { FEATURE_GUIDE } = await import('../../lib/featureGuide')
let swept = 0
for (const entry of FEATURE_GUIDE) {
  if (!entry.command || entry.command === 'new-scratch') continue
  act(() => {
    setup.mockInput.pressKey('?')
  })
  await settle(100)
  await type('latest features and how to use them')
  act(() => {
    setup.mockInput.pressEnter()
  })
  await until(guideOpen)
  if (!guideOpen()) fail(`${entry.id}: the guide did not open; the command before it left something behind:\n${setup.captureCharFrame()}`)
  // The guide's search reads letters only one at a time; a title's own words find it.
  await pick(
    entry.title
      .replace(/[^A-Za-z ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
    entry.title,
  )
  await type('o')
  await until(() => !guideOpen())
  await settle(150)
  const frame = setup.captureCharFrame()
  if (guideOpen()) fail(`${entry.id}: the guide stayed open after Try it:\n${frame}`)
  if (/not available here|Turn on the .* plugin/.test(frame)) fail(`${entry.id}: Try it could not run ${entry.command}:\n${frame}`)
  swept += 1
  // Escape until nothing is open, which is when the app asks to quit; answer no.
  const quitting = () => setup.captureCharFrame().includes('EXIT BRUMBY?')
  for (let i = 0; i < 6 && !quitting(); i += 1) {
    act(() => {
      setup.mockInput.pressEscape()
    })
    await settle(100)
  }
  // A command may place a window, which Escape leaves alone: close it with its own chord.
  if (!quitting()) {
    act(() => {
      setup.mockInput.pressKey('b', { ctrl: true })
    })
    await settle(60)
    act(() => {
      setup.mockInput.pressKey('x')
    })
    await settle(200)
    for (let i = 0; i < 6 && !quitting(); i += 1) {
      act(() => {
        setup.mockInput.pressEscape()
      })
      await settle(100)
    }
  }
  if (!quitting()) fail(`${entry.id}: what ${entry.command} opened would not close:\n${setup.captureCharFrame()}`)
  act(() => {
    setup.mockInput.pressKey('n')
  })
  await settle(60)
}
console.log(`featureGuideTryItSmoke: PASS (${CASES.length} cases, ${swept} entries' commands ran)`)
process.exit(0)
