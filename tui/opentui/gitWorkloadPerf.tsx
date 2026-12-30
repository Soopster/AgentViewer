/** @jsxImportSource @opentui/react */
// Count real Git reads on open, then isolate mounting and scrolling from Git I/O.
import React from 'react'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ScrollBoxRenderable } from '@opentui/core'
import { localWorkspaceTransport as transport } from '../../lib/git/workspaceService'
import { git } from '../../lib/git/command'
import type { GitKeyEvent } from '../../plugins/git/tui/GitPopover'
import { GitBrowser } from '../../plugins/git/tui/GitBrowser'
import { GitWorkspace } from '../../plugins/git/tui/GitWorkspace'
import { DARK_THEME } from '../theme'
import { act, testRender } from './testRender'

const cwd = await mkdtemp(join(tmpdir(), 'git-workload-'))
const previousReviewDirectory = process.env.BRUMBY_REVIEW_DIR
process.env.BRUMBY_REVIEW_DIR = join(cwd, '.git', 'review-store')
const snapshot = transport.snapshot,
  preview = transport.preview
const size = { width: 130, height: 40 }
const props = { ...size, cwd, theme: DARK_THEME, onClose() {}, onKeyHandlerReady() {} }
let reads = 0,
  previews = 0
try {
  await git(cwd, ['init', '-q', '-b', 'main'])
  await writeFile(join(cwd, 'example.ts'), 'const fixture = 1\n')
  const base = await snapshot(cwd)
  transport.snapshot = async (root) => {
    reads++
    return snapshot(root)
  }
  transport.preview = async (...args) => {
    previews++
    return preview(...args)
  }
  const browser = await testRender(<GitBrowser {...props} />, size)
  try {
    for (let i = 0; i < 80 && !browser.captureCharFrame().includes('[Repo] main'); i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
        await browser.flush()
      })
    }
    assert.ok(browser.captureCharFrame().includes('[Repo] main'))
    console.log('Browser open', { reads, previews })
  } finally {
    await act(async () => browser.renderer.destroy())
  }

  const files = Array.from({ length: 2000 }, (_, i) => ({
    path: 'file-' + String(i).padStart(4, '0') + '.ts',
    x: ' ',
    y: 'M',
    conflict: false,
  }))
  let stageReads = 0
  transport.snapshot = async () => {
    stageReads++
    return { ...base, files }
  }
  const paths: (string | null)[] = []
  let key: (event: GitKeyEvent) => unknown = () => {}
  transport.preview = async (_, side, path) => {
    paths.push(path)
    return { side, path, patch: '', revision: base.revision }
  }
  const start = performance.now()
  const setup = await testRender(
    <GitWorkspace
      {...props}
      onKeyHandlerReady={(handler) => {
        key = handler
      }}
      embedded
      refreshRevision={base.revision}
      onReview={() => {}}
    />,
    size,
  )
  try {
    const settle = async () => {
      for (let i = 0; i < 3; i++)
        await act(async () => {
          await setup.flush()
        })
    }
    await settle()
    const mountMs = performance.now() - start
    const tree = setup.renderer.root.findDescendantById('git-workspace-files') as ScrollBoxRenderable
    assert.ok(setup.captureCharFrame().includes('file-0000.ts'))
    const mounted = tree.content.getChildren().length
    console.log('Staging open', { stageReads, mounted, mountMs })
    for (const [top, name] of [
      [1000, '1000'],
      [2000, '1999'],
      [0, '0000'],
    ] as const) {
      await act(async () => {
        tree.scrollTo(top)
      })
      await settle()
      assert.ok(setup.captureCharFrame().includes('file-' + name + '.ts'), name)
    }
    for (let i = 0; i < 8; i++) {
      await act(async () => {
        key({ name: 'down', sequence: '', ctrl: false, shift: false })
      })
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120))
    })
    console.log('Preview paths', paths)
    assert.deepEqual(paths, ['file-0000.ts', 'file-0008.ts'])
    await act(async () => {
      tree.scrollTo(1000)
    })
    await settle()
    const y = setup
      .captureCharFrame()
      .split('\n')
      .findIndex((line) => line.includes('file-1002.ts'))
    assert.ok(y >= 0)
    await act(async () => {
      await setup.mockMouse.click(tree.x + 3, y)
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120))
    })
    assert.equal(paths.at(-1), 'file-1002.ts', 'virtual rows keep their absolute mouse targets')
    assert.equal(reads, 1)
    assert.equal(previews, 0)
    assert.equal(stageReads, 1)
    assert.ok(mounted <= size.height * 3 + 2)
  } finally {
    await act(async () => setup.renderer.destroy())
  }
} finally {
  transport.snapshot = snapshot
  transport.preview = preview
  if (previousReviewDirectory === undefined) delete process.env.BRUMBY_REVIEW_DIR
  else process.env.BRUMBY_REVIEW_DIR = previousReviewDirectory
  await rm(cwd, { recursive: true, force: true })
}
