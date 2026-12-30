/** @jsxImportSource @opentui/react */
// A file the editor opens must be the whole file.
//
// The terminal edit buffer holds 1,048,576 characters and discards the rest
// without saying so, while the editor advertised a 2 MB limit: a 1.5 MB file
// opened as "Opened main.ts" with two thirds of it missing, and the editor
// then computed every offset, line number and language-server position against
// content that was not the file. Nothing else notices — a truncated buffer
// renders exactly like a short file.
import React from 'react'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RGBA, SyntaxStyle, type TextareaRenderable } from '@opentui/core'
import { testRender, testRenderWithSyntaxStyle, act } from './testRender'
import { DARK_THEME } from '../theme'
import { MAX_EDITOR_BUFFER_CHARS } from '../../plugins/editor/tui/editorLargeFile'
import { EditorPopover } from '../../plugins/editor/tui/EditorPopover'

const BUFFER_LIMIT_CHARS = 1024 * 1024
const workspace = await mkdtemp(join(tmpdir(), 'brumby-editor-large-file-'))
const originalServer = process.env.BRUMBY_TYPESCRIPT_LSP_BIN
process.env.BRUMBY_TYPESCRIPT_LSP_BIN = join(workspace, 'absent-language-server')
const syntaxStyleDefinitions = { default: { fg: RGBA.fromHex(DARK_THEME.text) } }
let syntaxStyle!: SyntaxStyle

function sourceOfBytes(target: number): string {
  const lines: string[] = []
  let size = 0
  for (let index = 0; size < target; index += 1) {
    const line = `export const value${index} = ${index}`
    lines.push(line)
    size += line.length + 1
  }
  return `${lines.join('\n')}\n`
}

async function open(path: string): Promise<{ text: string; frame: string; content: string | null }> {
  const setup = await testRenderWithSyntaxStyle(
    syntaxStyleDefinitions,
    (style) => {
      syntaxStyle = style
      return (
        <EditorPopover
          cwd={workspace}
          initialPath={path}
          theme={DARK_THEME}
          width={100}
          height={28}
          syntaxStyle={syntaxStyle}
          onClose={() => {}}
          onKeyHandlerReady={() => {}}
        />
      )
    },
    { width: 100, height: 28 },
  )
  try {
    const deadline = performance.now() + 8_000
    let editor: TextareaRenderable | null = null
    while (performance.now() < deadline) {
      await act(async () => {
        await setup.flush()
        await new Promise((resolve) => setTimeout(resolve, 8))
      })
      editor = setup.renderer.root.findDescendantById('project-editor-textarea') as TextareaRenderable | null
      if (editor || setup.captureCharFrame().includes('limit')) break
    }
    // Settle, so a buffer that mounts and is then rejected is seen as rejected.
    const settleDeadline = performance.now() + 1_200
    while (performance.now() < settleDeadline) {
      await act(async () => {
        await setup.flush()
        await new Promise((resolve) => setTimeout(resolve, 8))
      })
    }
    editor = setup.renderer.root.findDescendantById('project-editor-textarea') as TextareaRenderable | null
    return { text: '', frame: setup.captureCharFrame(), content: editor?.plainText ?? null }
  } finally {
    act(() => setup.renderer.destroy())
  }
}

try {
  // Both files exist before the first render: the project listing is cached
  // per workspace, so a file written between renders would never be listed.
  const fittingPath = join(workspace, 'fits.ts')
  const fitting = sourceOfBytes(BUFFER_LIMIT_CHARS - 64 * 1024)
  await writeFile(fittingPath, fitting, 'utf8')
  const oversizePath = join(workspace, 'oversize.ts')
  const oversize = sourceOfBytes(BUFFER_LIMIT_CHARS + 512 * 1024)
  await writeFile(oversizePath, oversize, 'utf8')

  // Comfortably inside the buffer's capacity: must open, whole.
  const fits = await open(fittingPath)
  if (fits.content == null) throw new Error(`A file inside the buffer limit did not open:\n${fits.frame}`)
  if (fits.content !== fitting) {
    throw new Error(`A file inside the buffer limit opened with ${fits.content.length} of ${fitting.length} characters`)
  }
  console.log(`A ${(fitting.length / 1024).toFixed(0)}KB file opens with every character intact.`)

  // Past capacity: opens read-only rather than being refused. Refusing it made
  // the one thing still worth doing — reading the file — impossible too. What
  // must never happen is a truncated buffer being presented as the whole file,
  // so the tab has to say what it is showing; that it also refuses edits and
  // saves is pinned by editorLargeFileOpenSmoke.
  const over = await open(oversizePath)
  if (over.content == null) {
    throw new Error(`A ${(oversize.length / 1024 / 1024).toFixed(1)}MB file was refused instead of opened read-only:\n${over.frame}`)
  }
  if (over.content.length > MAX_EDITOR_BUFFER_CHARS || !oversize.startsWith(over.content)) {
    throw new Error(`A large file's buffer must be a prefix of it that fits: held ${over.content.length}` + ` of ${oversize.length} characters:\n${over.frame}`)
  }
  if (!/read-only/i.test(over.frame)) {
    throw new Error(`A partially loaded file was presented without saying so:\n${over.frame}`)
  }
  console.log('A file past the buffer limit opens read-only, labelled, holding a prefix that fits.')
  console.log('Editor large-file smoke passed')
} finally {
  if (originalServer == null) delete process.env.BRUMBY_TYPESCRIPT_LSP_BIN
  else process.env.BRUMBY_TYPESCRIPT_LSP_BIN = originalServer
  syntaxStyle.destroy()
  await rm(workspace, { recursive: true, force: true })
}
