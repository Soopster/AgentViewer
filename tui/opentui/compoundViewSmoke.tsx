/** @jsxImportSource @opentui/react */
// The Compound Engineering panel and composer strip over a temporary repository.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { useState } from 'react'
import { act, testRender } from './testRender'
import { DARK_THEME } from '../theme'

const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'compound-view-')))
process.chdir(home)
const { module } = await import('../../plugins/compound-engineering/tui')
const { composer: strip } = await import('../../plugins/compound-engineering/tui/composer')
const { initProject } = await import('../../lib/compound/project')
const { tuiCompound } = await import('./shell/compoundService')

const repo = path.join(home, 'repo')
mkdirSync(path.join(repo, '.git'), { recursive: true })
await initProject(repo)
const write = (file: string, content: string) => {
  mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
  writeFileSync(path.join(repo, file), content)
}
const planPath = 'docs/plans/2026-12-06-0900-feat-albums-plan.md'
write(planPath, '---\ntitle: Albums plan\ndate: 2026-12-06\nartifact_contract: ce-unified-plan/v1\n---\n# Albums\n\n## Implementation Units\n\n### U1. Store\n')
write('docs/solutions/bug/cache.md', '---\ntitle: Stale cache\ndate: 2026-12-05\nmodule: m\nproblem_type: bug\ncomponent: cache\nseverity: low\n---\n')
write('docs/solutions/bug/auth.md', '---\ntitle: Login loop\ndate: 2026-12-04\nmodule: m\nproblem_type: bug\ncomponent: auth\nseverity: low\n---\n')

const inserted: string[] = [],
  ran: string[] = []
const View = module.views['compound-engineering'] as any
let keys: (key: any) => boolean | void = () => false
function Host({ size }: { size: { width: number; height: number } }) {
  const [values, setValues] = useState<Record<string, unknown>>({})
  const useViewState = (name: string, initial: unknown) => [
    name in values ? values[name] : initial,
    (next: any) => setValues((all) => ({ ...all, [name]: typeof next === 'function' ? next(name in all ? all[name] : initial) : next })),
  ]
  return (
    <View
      services={{
        repository: { cwd: repo, sessionId: null },
        compound: tuiCompound,
        composer: {
          insertText: (text: string) => {
            inserted.push(text)
          },
          appendDiffNote: () => {},
        },
        playbooks: { write: async () => ({ path: 'p' }) },
        'run-launch': { start: async () => {} },
      }}
      theme={DARK_THEME}
      syntaxStyle={null}
      width={size.width}
      height={size.height}
      placement="window"
      zIndex={1}
      focused
      useState={useViewState}
      registerKeys={(h: any) => {
        if (h) keys = h
      }}
      setCapture={() => {}}
      close={() => {}}
    />
  )
}
const size = { width: 110, height: 36 }
const t = await testRender(<Host size={size} />, size)
const settle = async (ms = 150) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
    await t.flush?.()
  })
  await t.renderOnce()
}
const press = async (name: string, extra: object = {}) => {
  await act(async () => {
    keys({ name, sequence: name.length === 1 ? name : '', ctrl: false, shift: false, meta: false, ...extra })
    await new Promise((r) => setTimeout(r, 60))
  })
  await settle(80)
}
const frame = () => t.captureCharFrame()
const until = async (text: string) => {
  for (let i = 0; i < 40 && !frame().includes(text); i++) await settle(100)
  assert(frame().includes(text), `${text}\n${frame()}`)
}

await until('LATEST PLANS')
assert(frame().includes('1 plan · 2 learnings') && frame().includes('Albums plan'), frame())
await press('n')
assert.equal(inserted.at(-1), '/ce ')

await press('2')
await until('1 unit')
await press('c')
assert.equal(inserted.at(-1), `/ce /work ${planPath}`)
await press('t')
await until('Team run')
await press('escape')

// A click on a tab switches to it.
const row = frame()
  .split('\n')
  .findIndex((line) => line.includes('Learnings'))
await act(async () => {
  await t.mockMouse.click(frame().split('\n')[row]!.indexOf('Learnings') + 2, row)
})
await until('Login loop')
await press('/')
await act(async () => {
  await t.mockInput.typeText('cache')
})
await settle()
assert(frame().includes('Stale cache') && !frame().includes('Login loop'), frame())
await press('return')

// Open, edit, and keep the draft when the file moved under it.
await press('return')
await until('esc back')
await press('e')
await until('Editing docs/solutions')
await act(async () => {
  await t.mockInput.typeText('DRAFT ')
})
await settle()
const learning = () => readFileSync(path.join(repo, 'docs/solutions/bug/cache.md'), 'utf8')
write('docs/solutions/bug/cache.md', `${learning()}added elsewhere\n`)
await press('s', { ctrl: true })
await settle(300)
assert(!learning().includes('DRAFT') && frame().includes('DRAFT'), frame())
await press('r', { ctrl: true })
await until('added elsewhere')
await act(async () => {
  await t.mockInput.typeText('SAVED ')
})
await settle()
await press('s', { ctrl: true })
for (let i = 0; i < 20 && !learning().includes('SAVED'); i++) await settle(100)
assert(learning().includes('SAVED') && learning().includes('added elsewhere'), learning())
await press('escape')
await press('6')
await until('/ce /brainstorm')
t.renderer.destroy()

const Strip = strip.accessories['compound-strip'] as any
let rows = 0
const s = await testRender(
  <Strip
    pluginId="compound-engineering"
    accessoryId="compound-strip"
    session={{ provider: 'claude', sessionId: 'x' }}
    cwd={repo}
    draft=""
    visible
    disabled={false}
    signal={new AbortController().signal}
    theme={DARK_THEME}
    width={110}
    marginLeft={0}
    services={{
      composer: {
        sendDraft: () => {},
        stageDraft: (text: string) => {
          inserted.push(text)
        },
      },
      commands: {
        run: (id: string) => {
          ran.push(id)
        },
      },
    }}
    report={(value: { rows: number }) => {
      rows = value.rows
    }}
    registerKeys={() => {}}
  />,
  { width: 110, height: 3 },
)
const wait = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 200))
    await s.flush?.()
  })
  await s.renderOnce()
}
for (let i = 0; i < 30 && !s.captureCharFrame().includes('Brainstorm'); i++) await wait()
const line = s.captureCharFrame().split('\n')[0]!
assert(line.includes('1 plan · 2 learnings') && rows === 1, line)
for (const label of [' Open ', ' Brainstorm ']) {
  await act(async () => {
    await s.mockMouse.click(line.indexOf(label) + 2, 0)
  })
  await wait()
}
assert.deepEqual(ran, ['compound-open'])
assert.equal(inserted.at(-1), '/ce /brainstorm ')
s.renderer.destroy()
rmSync(home, { recursive: true, force: true })
console.log('compoundViewSmoke ok')
process.exit(0)
