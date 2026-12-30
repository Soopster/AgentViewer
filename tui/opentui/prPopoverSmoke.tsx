/** @jsxImportSource @opentui/react */
// The GitPopover-style PR review popover against a fake `gh` that serves one open PR.
import React from 'react'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'
import { PullRequestPopover } from '../../plugins/pull-requests/tui/PullRequestPopover'

const dir = mkdtempSync(path.join(tmpdir(), 'pr-popover-smoke-'))
process.chdir(dir)
const listed = {
  number: 7,
  title: 'Refine the parser',
  state: 'OPEN',
  url: 'https://github.com/octo/repo/pull/7',
  isDraft: false,
  author: { login: 'ann' },
  headRefName: 'parser',
  baseRefName: 'main',
  updatedAt: '2026-01-02T00:00:00Z',
}
const patch = (name: string, lines: number) =>
  `@@ -1,1 +1,${lines + 1} @@\n const ${name} = 0\n${Array.from({ length: lines }, (_, i) => `+const ${name}${i} = ${i}`).join('\n')}`
const files = ['alpha', 'beta', 'gamma'].map((name) => ({
  filename: `src/${name}.ts`,
  status: 'modified',
  additions: 40,
  deletions: 0,
  changes: 40,
  patch: patch(name, 40),
}))
const answers: Record<string, unknown> = {
  list: [listed],
  view: {
    ...listed,
    body: 'Splits the parser.',
    additions: 120,
    deletions: 0,
    changedFiles: 3,
    mergeable: 'MERGEABLE',
    reviewDecision: '',
    headRefOid: 'abc123',
    labels: [],
    reviews: [{ id: 'r1', author: { login: 'rev' }, body: 'Looks close', state: 'COMMENTED', submittedAt: '2026-01-02T00:00:00Z' }],
    reviewRequests: [],
    commits: [],
    statusCheckRollup: [],
  },
  files,
  comments: [],
}
for (const [name, value] of Object.entries(answers)) writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(value))
writeFileSync(
  path.join(dir, 'gh'),
  `#!/bin/sh
case "$1 $2" in
  "auth status") ;;
  "repo view") echo octo/repo ;;
  "api user") echo me ;;
  "pr list") cat "${dir}/list.json" ;;
  "pr view") cat "${dir}/view.json" ;;
  "api repos/octo/repo/pulls/7/files") cat "${dir}/files.json" ;;
  "api repos/octo/repo/"*) cat "${dir}/comments.json" ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`,
  { mode: 0o755 },
)
process.env.PATH = `${dir}:${process.env.PATH}`

type Key = { name: string; ctrl: boolean; shift: boolean; sequence: string }
let handleKey: ((key: Key) => boolean) | null = null
let askedPrompt = ''

const setup = await testRender(
  <PullRequestPopover
    cwd={process.cwd()}
    theme={DARK_THEME}
    width={170}
    height={45}
    onClose={() => {}}
    onKeyHandlerReady={(handler) => {
      handleKey = handler
    }}
    onAskAgent={(prompt) => {
      askedPrompt = prompt
    }}
  />,
  { width: 170, height: 45 },
)

async function flush(ms = 200) {
  await act(async () => {
    await setup.flush()
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
  await setup.flush()
}

async function press(name: string, mods: Partial<Key> = {}): Promise<boolean> {
  let consumed = true
  await act(async () => {
    consumed = handleKey?.({ name, ctrl: false, shift: false, sequence: name, ...mods }) ?? true
  })
  return consumed
}

try {
  // gh calls take a while — poll until the PR header lands in [1] Overview.
  let frame = ''
  for (let attempt = 0; attempt < 60; attempt++) {
    await flush(500)
    frame = setup.captureCharFrame()
    if (/#\d+ /.test(frame) && !frame.includes('loading…')) break
  }
  if (!/#\d+ /.test(frame)) throw new Error(`PR never loaded:\n${frame}`)
  for (const section of ['[1] Overview', '[2] Files', '[3] Discussion', '[4] Pull requests']) {
    if (!frame.includes(section)) throw new Error(`Missing section ${section}:\n${frame}`)
  }
  if (!frame.includes('shift-tab return left')) throw new Error(`Diff pane should start focused:\n${frame}`)

  const readIndicator = (text: string): { bottom: number; total: number } => {
    const match = /(\d+)\/(\d+)\s+file \d+\//.exec(text)
    if (!match) throw new Error(`Missing scroll/file indicator:\n${text}`)
    return { bottom: Number(match[1]), total: Number(match[2]) }
  }
  const initial = readIndicator(frame)

  // G jumps to the end of the whole-PR diff, g returns to the top.
  await press('g', { shift: true })
  await flush()
  frame = setup.captureCharFrame()
  const atEnd = readIndicator(frame)
  if (atEnd.bottom !== atEnd.total) throw new Error(`G did not reach the end (${atEnd.bottom}/${atEnd.total})`)
  await press('g')
  await flush()
  frame = setup.captureCharFrame()
  if (readIndicator(frame).bottom !== initial.bottom) throw new Error(`g did not return to the top:\n${frame}`)

  // } steps by hunk and carries on into the next file.
  for (let step = 0; step < 2 && !frame.includes('file 2/'); step++) {
    await press('}', { sequence: '}' })
    await flush()
    frame = setup.captureCharFrame()
  }
  if (!frame.includes('file 2/')) throw new Error(`} did not reach file 2:\n${frame}`)

  // z folds the current file.
  await press('z')
  await flush()
  frame = setup.captureCharFrame()
  if (!frame.includes('▸')) throw new Error(`Collapse marker not shown after z:\n${frame}`)
  await press('z')
  await flush()

  // 3 activates the Discussion section and moves focus left.
  await press('3', { sequence: '3' })
  await flush()
  frame = setup.captureCharFrame()
  if (!frame.includes('tab focus right')) throw new Error(`Section key did not move focus left:\n${frame}`)
  if (!frame.includes('Discussion')) throw new Error(`Discussion pane label missing:\n${frame}`)

  // Back to the diff; a on a code line opens the inline note composer (Esc cancels).
  // The diff's own keys work from the Files section only.
  await press('2', { sequence: '2' })
  await press('tab')
  await flush()
  for (let attempt = 0; attempt < 20; attempt++) {
    await press('a', { sequence: 'a' })
    await flush()
    frame = setup.captureCharFrame()
    if (frame.includes('Enter submit')) break
    await press('j')
  }
  if (!frame.includes('Enter submit')) throw new Error(`Inline note composer did not open:\n${frame}`)
  await press('escape')
  await flush()
  frame = setup.captureCharFrame()
  if (frame.includes('Enter submit')) throw new Error(`Esc did not close the composer:\n${frame}`)

  // The root keyboard dispatcher must let printable keys reach the focused
  // Ask Agent textarea instead of preventing them at the popover boundary.
  await press('?', { sequence: '?' })
  await flush()
  frame = setup.captureCharFrame()
  if (!frame.includes('Ask the active agent')) throw new Error(`Ask Agent composer did not open:\n${frame}`)
  if (await press('x', { sequence: 'x' })) throw new Error('Ask Agent text input was consumed by the popover key handler')
  await act(async () => {
    await setup.mockInput.typeText('check the parser')
  })
  act(() => {
    setup.mockInput.pressEnter()
  })
  await flush()
  if (!askedPrompt.includes('Question: check the parser')) throw new Error(`Enter did not submit Ask Agent text:\n${askedPrompt}`)

  console.log('PR popover GitPopover-style smoke passed')
} finally {
  act(() => {
    setup.renderer.destroy()
  })
}
process.exit(0)
