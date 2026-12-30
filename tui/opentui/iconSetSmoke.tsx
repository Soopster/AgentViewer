/** @jsxImportSource @opentui/react */
// The View Studio icon set reaches surfaces outside the transcript: a Nerd Font set draws
// tree markers, folder/file icons, git status and branch icons in the Git review, and
// Standard draws exactly the glyphs it always did (no private-use codepoints at all).
import React from 'react'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'
import { GitReviewPopover } from '../../plugins/git/tui/GitPopover'
import { TuiIconSetContext, tuiIcons } from './iconContext'
import { NERD_FONT_ICONS, tuiFileIcon, tuiGitStatusIcon, tuiGlyph, tuiLeadingGlyph } from './icons'

const execFileAsync = promisify(execFile)
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}
const PRIVATE_USE = /[-]/

// Pure: Standard is the identity, a Nerd Font set maps by meaning.
for (const glyph of ['▼', '▶', '✓', '⚠', '●', '⎇', '↑', '×']) check(tuiGlyph('standard', glyph) === glyph, `standard changed ${glyph}`)
check(tuiGlyph('nerd-font', '▼') === NERD_FONT_ICONS['tree-open'] && tuiGlyph('nerd-font', '⚠') === NERD_FONT_ICONS.attention, 'nerd glyphs not mapped')
check(tuiGlyph('nerd-font', '·') === '·' && tuiGlyph('nerd-font', 'x') === 'x', 'an unlisted glyph must be drawn as it is')
check(
  tuiFileIcon('standard', 'a.ts') === '' && tuiFileIcon('nerd-font', 'a.ts') === '' && tuiFileIcon('nerd-font', 'package.json') === '',
  'file icons wrong',
)
check(
  tuiFileIcon('nerd-font', 'src', 'dir', true) === NERD_FONT_ICONS['folder-open'] && tuiFileIcon('nerd-font', 'weird.zzz') === NERD_FONT_ICONS.file,
  'folder/default icons wrong',
)
check(
  tuiGitStatusIcon('standard', 'M') === 'M' &&
    tuiGitStatusIcon('nerd-font', 'M') === NERD_FONT_ICONS.modified &&
    tuiGitStatusIcon('nerd-font', '?') === NERD_FONT_ICONS.question,
  'status icons wrong',
)
check(
  tuiLeadingGlyph('nerd-font', '  ✓ lint') === `  ${NERD_FONT_ICONS.success} lint` &&
    tuiLeadingGlyph('nerd-font', 'Checks') === 'Checks' &&
    tuiLeadingGlyph('standard', '  ✓ lint') === '  ✓ lint',
  'leading glyph wrong',
)
check(tuiIcons('nerd-font') === tuiIcons('nerd-font'), 'icon helpers must be stable per set (memoized surfaces compare them)')
// Every icon must be one BMP codepoint: astral glyphs are truncated by some terminals.
for (const [name, glyph] of Object.entries(NERD_FONT_ICONS)) check(glyph.length === 1, `${name} is not a single BMP codepoint`)

// Rendered: the Git review in each set.
const cwd = await realpath(await mkdtemp(join(tmpdir(), 'brumby-icons-')))
const git = (...args: string[]) => execFileAsync('git', args, { cwd })
await git('init', '-q', '-b', 'main')
await git('config', 'user.email', 'smoke@example.com')
await git('config', 'user.name', 'Smoke')
await mkdir(join(cwd, 'src'))
await writeFile(join(cwd, 'src', 'app.ts'), 'export const a = 1\n')
await writeFile(join(cwd, 'README.md'), '# x\n')
await git('add', '.')
await git('commit', '-q', '-m', 'init')
await writeFile(join(cwd, 'src', 'app.ts'), 'export const a = 2\n')
await writeFile(join(cwd, 'notes.md'), 'new\n')

async function render(set: 'standard' | 'nerd-font'): Promise<string> {
  const setup = await testRender(
    <TuiIconSetContext.Provider value={set}>
      <GitReviewPopover cwd={cwd} theme={DARK_THEME} width={130} height={36} onClose={() => {}} onKeyHandlerReady={() => {}} />
    </TuiIconSetContext.Provider>,
    { width: 130, height: 36 },
  )
  let frame = ''
  for (let attempt = 0; attempt < 40 && !frame.includes('app.ts'); attempt++) {
    await act(async () => {
      await setup.flush()
      await new Promise((resolve) => setTimeout(resolve, 100))
    })
    frame = setup.captureCharFrame()
  }
  setup.renderer.destroy()
  return frame
}
try {
  const standard = await render('standard')
  check(standard.includes('app.ts'), `the Git review did not list the change:\n${standard}`)
  check(!PRIVATE_USE.test(standard), `Standard drew a Nerd Font glyph:\n${standard}`)
  check(standard.includes('▼ src'), `Standard lost its tree marker:\n${standard}`)
  const nerd = await render('nerd-font')
  check(nerd.includes(`${NERD_FONT_ICONS['tree-open']} ${NERD_FONT_ICONS['folder-open']} src`), `no folder icon in the file tree:\n${nerd}`)
  check(nerd.includes(`${NERD_FONT_ICONS.modified}  app.ts`), `no status + TypeScript icon on the changed file:\n${nerd}`)
  check(nerd.includes(`${NERD_FONT_ICONS.question}  notes.md`), `no untracked + markdown icon:\n${nerd}`)
  check(nerd.includes(`${NERD_FONT_ICONS.branch} main`), `no branch icon in the status box:\n${nerd}`)
  console.log('iconSetSmoke: ok (mapping, file/status icons, BMP-only, Git review in Standard and Nerd Font)')
} finally {
  await rm(cwd, { recursive: true, force: true })
}
process.exit(0)
