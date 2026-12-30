/** @jsxImportSource @opentui/react */
// The Spec Kit panel and composer strip over a real temporary repository: rows, ticking,
// answering, editing with a conflict, mouse tabs, a team plan and the strip's actions.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { useState } from 'react'
import { act, testRender } from './testRender'
import { DARK_THEME } from '../theme'

const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'spec-kit-view-')))
process.chdir(home)
const { module } = await import('../../plugins/spec-kit/tui')
const { composer: strip } = await import('../../plugins/spec-kit/tui/composer')
const { createFeature, initProject } = await import('../../lib/specKit/project')
const { tuiSpecKit } = await import('./shell/specKitService')

const repo = path.join(home, 'repo')
mkdirSync(path.join(repo, '.git'), { recursive: true })
await initProject(repo)
const feature = await createFeature(repo, 'Photo albums')
const dir = path.join(repo, 'specs', feature)
const read = (name: string) => readFileSync(path.join(dir, name), 'utf8')
writeFileSync(
  path.join(dir, 'spec.md'),
  '# Feature Specification: Albums\n\n## Requirements\n\n- **FR-001**: Albums MUST exist [NEEDS CLARIFICATION: nested?]\n',
)
writeFileSync(path.join(dir, 'plan.md'), '# Implementation Plan: Albums\n')
writeFileSync(path.join(dir, 'tasks.md'), '## Phase 1: Setup\n\n- [ ] T001 Create src/db.ts\n- [ ] T002 Create src/ui.ts\n')

const inserted: string[] = [],
  sent: string[] = [],
  ran: string[] = []
const View = module.views['spec-kit'] as any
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
        'spec-kit': tuiSpecKit,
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
let keys: (key: any) => boolean | void = () => false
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

await until(feature)
assert(frame().includes('FEATURES') && frame().includes('1 open clarification'), frame())
await press('n')
assert.equal(inserted.at(-1), '/speckit /clarify ')

await press('2')
await until('NEEDS CLARIFICATION')
await press('return')
await act(async () => {
  await t.mockInput.typeText('one level')
})
await settle()
await press('return')
for (let i = 0; i < 20 && !read('spec.md').includes('one level'); i++) await settle(100)
assert(read('spec.md').includes('Albums MUST exist one level'), read('spec.md'))

// A click on a tab switches to it.
const row = frame()
  .split('\n')
  .findIndex((line) => line.includes('4 Tasks'))
await act(async () => {
  await t.mockMouse.click(frame().split('\n')[row]!.indexOf('4 Tasks') + 2, row)
})
await until('T001')
// The phase heading comes first: it implements the whole phase.
await press('j')
await press('space')
for (let i = 0; i < 20 && !read('tasks.md').includes('[X] T001'); i++) await settle(100)
assert(read('tasks.md').includes('- [X] T001'), read('tasks.md'))

await press('t')
await until('Team run')
await press('escape')

// Editing: a save refused because the file moved keeps the draft.
await until('T001')
await press('e')
await until('Editing specs/')
await act(async () => {
  await t.mockInput.typeText('DRAFT ')
})
await settle()
writeFileSync(path.join(dir, 'tasks.md'), `${read('tasks.md')}- [ ] T003 added elsewhere\n`)
await press('s', { ctrl: true })
await settle(300)
assert(!read('tasks.md').includes('DRAFT') && frame().includes('DRAFT'), frame())
await press('r', { ctrl: true })
await until('T003')
await act(async () => {
  await t.mockInput.typeText('SAVED ')
})
await settle()
await press('s', { ctrl: true })
for (let i = 0; i < 20 && !read('tasks.md').includes('SAVED'); i++) await settle(100)
assert(read('tasks.md').includes('SAVED') && read('tasks.md').includes('T003'), read('tasks.md'))
t.renderer.destroy()

const Strip = strip.accessories['spec-kit-strip'] as any
let rows = 0
const s = await testRender(
  <Strip
    pluginId="spec-kit"
    accessoryId="spec-kit-strip"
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
        sendDraft: (text: string) => {
          sent.push(text)
        },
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
for (let i = 0; i < 30 && !s.captureCharFrame().includes('Compose'); i++) await wait()
const line = s.captureCharFrame().split('\n')[0]!
assert(line.includes('next:') && rows === 1, line)
for (const label of [' Open ', ' Send ']) {
  await act(async () => {
    await s.mockMouse.click(line.indexOf(label) + 2, 0)
  })
  await wait()
}
assert.deepEqual(ran, ['spec-kit-open'])
assert(sent.at(-1)?.startsWith('/speckit /'), String(sent))
s.renderer.destroy()
rmSync(home, { recursive: true, force: true })
console.log('specKitViewSmoke ok')
process.exit(0)
