/** @jsxImportSource @opentui/react */
// Cost of code in the TUI: the plugin view over a stand-in report draws the
// totals, says what is unpriced, groups by directory and model, orders by
// what was thrown away, and opens a file on Enter.
import React from 'react'
import assert from 'node:assert/strict'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'
import type { FileCost, LineCostReport } from '../../lib/lineCost/model'

const file = (path: string, spent: number, surviving: number, rewrites: number, unpricedEdits = 0, model = 'claude-opus-5-5'): FileCost => ({
  path,
  exists: true,
  edits: 2,
  unpricedEdits,
  spent,
  surviving,
  discarded: spent - surviving,
  rewrites,
  lines: 10,
  attributedLines: 8,
  sessions: 1,
  topModel: spent > 0 ? model : null,
  topProvider: 'claude',
  byModel: spent > 0 ? { [model]: { spent, surviving } } : {},
})
const report: LineCostReport = {
  repoRoot: '/repo',
  generatedAt: Date.now(),
  sessions: 3,
  files: [file('src/big.ts', 12.5, 10, 0), file('src/churn.ts', 4, 0.5, 3, 0, 'gpt-5-codex'), file('lib/codex.ts', 0, 0, 0, 2)],
  truncatedFiles: 0,
  totals: { spent: 16.5, surviving: 10.5, discarded: 6, unattributed: 30, rewrites: 3, edits: 6, unpricedEdits: 2, pricedTurns: 4, unpricedTurns: 3 },
  models: [
    { model: 'claude-opus-5-5', files: 1, spent: 12.5, surviving: 10 },
    { model: 'gpt-5-codex', files: 1, spent: 4, surviving: 0.5 },
  ],
  coverage: [
    { provider: 'claude', turns: 4, pricedTurns: 4 },
    { provider: 'codex', turns: 3, pricedTurns: 0 },
  ],
}
const asked: (string | null)[] = []
const opened: string[] = []
const { module } = await import('../../plugins/line-cost/tui')
const LineCost = module.views['line-cost']!
let keys: ((key: { name: string; sequence: string; ctrl: boolean; shift: boolean }) => unknown) | null = null
const press = async (sequence: string, name = sequence) => {
  await act(async () => {
    keys?.({ name, sequence, ctrl: false, shift: false })
  })
  await act(async () => {
    await view.flush()
  })
}
const view = await testRender(
  <LineCost
    pluginId="line-cost"
    surfaceId="line-cost"
    instanceId="c"
    placement="overlay"
    target={{ sessionKey: null, cwd: '/repo/src' }}
    theme={DARK_THEME}
    accent={DARK_THEME.cyan}
    syntaxStyle={null}
    width={130}
    height={30}
    focused
    zIndex={60}
    services={{
      'line-cost': {
        report: async (cwd) => {
          asked.push(cwd)
          return report
        },
        file: async () => null,
      },
      repository: { cwd: '/repo/src', sessionId: null },
      'open-file': {
        open: (path) => {
          opened.push(path)
        },
      },
    }}
    useState={((name: string, initial: unknown) => React.useState(initial)) as never}
    onDispose={() => () => {}}
    registerKeys={(handler) => {
      keys = handler as never
    }}
    setCapture={() => {}}
    runCommand={() => false}
    close={() => {}}
  />,
  { width: 130, height: 30 },
)
const waitFor = async (what: string, predicate: (frame: string) => boolean) => {
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline && !predicate(view.captureCharFrame())) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    await act(async () => {
      await view.flush()
    })
  }
  assert(predicate(view.captureCharFrame()), `${what}:\n${view.captureCharFrame()}`)
}
const rowOrder = (frame: string, names: string[]) => names.map((name) => frame.indexOf(name))
try {
  await waitFor('totals and files', (frame) => frame.includes('$16.50 on edits') && frame.includes('src/big.ts'))
  if (process.env.SHOW) console.log(view.captureCharFrame())
  assert.deepEqual(asked, ['/repo/src'], 'the report was not asked for the repository the view targets')
  const first = view.captureCharFrame()
  assert(first.includes('$10.50 still in the code (64%)') && first.includes('$30.00 on turns with no edit'), first)
  assert(first.includes('Codex records no usage (3 turns unpriced)') && first.includes('2 of 6 edits unpriced, not free'), 'the coverage note is missing')
  assert(first.includes('no usage'), 'an unpriced file reads as $0')
  // s: most thrown away first — churn.ts ($3.50) above big.ts ($2.50).
  await press('s')
  await waitFor('ordered by thrown away', (frame) => frame.includes('most thrown away'))
  const [churn, big] = rowOrder(view.captureCharFrame(), ['src/churn.ts', 'src/big.ts'])
  assert(churn >= 0 && churn < big, 'ordering by thrown away did not put churn.ts first')
  // Enter opens the selected file at its repository path.
  await press('\r', 'return')
  assert.deepEqual(opened, ['/repo/src/churn.ts'])
  // d: directories; m: models.
  await press('d')
  await waitFor('directories', (frame) => frame.includes('src/ (2)') && frame.includes('lib/ (1)'))
  await press('m')
  await waitFor('models', (frame) => frame.includes('gpt-5-codex') && !frame.includes('src/ (2)'))
  console.log('Cost of code TUI: totals, coverage, unpriced files, ordering, open, directories and models.')
} finally {
  act(() => view.renderer.destroy())
}
process.exit(0)
