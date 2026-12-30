/** @jsxImportSource @opentui/react */
// Hint lines and numbered tabs are buttons: a click on a key in "r refresh ·
// esc close" sends that key to the surface, a click on "2 Inbox" selects that
// tab, and the text paints exactly as the plain hint did (leading spaces are
// where OpenTUI drops characters in a row of texts).
import React, { useState } from 'react'
import { testRender, act } from './testRender'
import { ClickableTabs, KeyDispatchProvider, KeyHints, parseKeyHints, keyFromLabel, type SyntheticKey } from './mouseKeys'
import { DARK_THEME } from '../theme'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

// Parser.
const flat = (hint: string) =>
  parseKeyHints(hint).map((segment) =>
    segment.map((piece) => `${piece.text}=${piece.key?.name ?? '-'}${piece.key?.shift ? '+S' : ''}${piece.key?.ctrl ? '+C' : ''}`).join('|'),
  )
assert(
  JSON.stringify(flat('r refresh · esc close')) === JSON.stringify(['r =r|refresh=r', 'esc =escape|close=escape']),
  `basic: ${JSON.stringify(flat('r refresh · esc close'))}`,
)
assert(flat('j/k move')[0] === 'j/=j|k =k|move=j', `alts: ${flat('j/k move')[0]}`)
assert(flat('1-7/tab switch')[0] === '1-7/=-|tab =tab|switch=tab', `range: ${flat('1-7/tab switch')[0]}`)
assert(flat('R changes')[0] === 'R =r+S|changes=r+S', 'shift letter')
assert(flat('⌃J newline')[0] === '⌃J =j+C|newline=j+C', 'ctrl')
assert(flat('⏎ open')[0] === '⏎ =return|open=return', 'return glyph')
assert(flat('Esc close')[0] === 'Esc =escape|close=escape', 'Esc')
assert(keyFromLabel('1-7') === null, 'range is not a key')
assert(flat('Delete it? y yes · Esc back')[0] === 'Delete it? =-|y =y|yes=y', `question: ${flat('Delete it? y yes · Esc back')[0]}`)
assert(flat('↑↓ select')[0] === '↑=up|↓ =down|select=up', `arrows: ${flat('↑↓ select')[0]}`)
assert(flat('Ctrl+S save')[0] === 'Ctrl+S =s+C|save=s+C', 'Ctrl+S')
assert(flat('PgUp/Dn page')[0] === 'PgUp/=pageup|Dn =pagedown|page=pageup', 'PgUp/Dn')
assert(flat('Checking saved identities…')[0] === 'Checking saved identities…=-', 'prose stays text')

const theme = DARK_THEME
const seen: string[] = []
function Harness() {
  const [tab, setTab] = useState(0)
  return (
    <KeyDispatchProvider dispatch={(key: SyntheticKey) => seen.push(`${key.name}${key.shift ? '+S' : ''}`)}>
      <box flexDirection="column" width={80} height={4}>
        <ClickableTabs tabs={['Overview', 'Inbox', 'PRs']} active={tab} theme={theme} onSelect={setTab} />
        <text>{`tab=${tab}`}</text>
        <KeyHints hint="o open on GitHub · R reload · j/k move · esc" theme={theme} width={80} />
      </box>
    </KeyDispatchProvider>
  )
}
const setup = await testRender(<Harness />, { width: 80, height: 4 })
await act(async () => {
  await setup.renderOnce()
})
const frame = setup.captureCharFrame().split('\n')
assert(frame[0]!.startsWith('1 Overview  2 Inbox  3 PRs'), `tabs painted: ${JSON.stringify(frame[0])}`)
assert(frame[2]!.startsWith('o open on GitHub · R reload · j/k move · esc'), `hints painted as text: ${JSON.stringify(frame[2])}`)
const at = (row: number, needle: string) => {
  const x = frame[row]!.indexOf(needle)
  assert(x >= 0, `no ${needle}`)
  return x
}
await act(async () => {
  await setup.mockMouse.click(at(0, 'Inbox'), 0)
})
await act(async () => {
  await setup.renderOnce()
})
assert(setup.captureCharFrame().split('\n')[1]!.startsWith('tab=1'), 'tab click selects')
for (const [needle, expected] of [
  ['open on', 'o'],
  ['R reload', 'r+S'],
  ['k move', 'k'],
  ['j/', 'j'],
  ['esc', 'escape'],
] as const) {
  seen.length = 0
  await act(async () => {
    await setup.mockMouse.click(at(2, needle), 2)
  })
  assert(seen[0] === expected, `click ${needle} sent ${seen.join(',')} not ${expected}`)
}
seen.length = 0
await act(async () => {
  await setup.mockMouse.click(at(2, ' · R'), 2)
})
console.log('mouseKeys smoke ok')
setup.renderer.destroy()
process.exit(0)
