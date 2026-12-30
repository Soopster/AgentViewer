import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

// Production React, real plugin views, deterministic repository and LSP responses.
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
    import { createRoot } from 'react-dom/client'
    import { useState } from 'react'
    import { CodeThemeProvider } from './components/CodeThemeContext'
    import { module as editor, applyTextEdits } from './plugins/editor/web'
    import { module as git } from './plugins/git/web'
    window.applyTextEdits = applyTextEdits
    const View = location.pathname === '/editor' ? editor.views.editor : git.views.diff
    function useScopedState(key, initial) {
      return useState(key === 'open' ? ['large.ts'] : key === 'active' ? 'large.ts' : initial)
    }
    createRoot(document.querySelector('#root')).render(<CodeThemeProvider><View placement="overlay"
      services={{repository:{cwd:'/fixture'}}} useState={useScopedState} close={()=>{}} /></CodeThemeProvider>)
  `,
  },
  bundle: true,
  write: false,
  outfile: 'fixture.js',
  format: 'esm',
  platform: 'browser',
  jsx: 'automatic',
  loader: { '.wasm': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'process.browser': 'true' },
})
const js = outputFiles.find((file) => file.path.endsWith('.js')).text
const css = readFileSync('app/globals.css', 'utf8').replace(/^@import[^;]+;/gm, '') + (outputFiles.find((file) => file.path.endsWith('.css'))?.text ?? '')
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined) })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => {
    errors.push(error.message)
    console.error(error.message.slice(0, 160))
  })
  const content = Array.from({ length: 12000 }, (_, i) => `const value${i} = ${i}`).join('\n')
  const status = Array.from({ length: 5000 }, (_, i) => ({ path: `src/file-${i}.ts`, x: ' ', y: 'M' }))
  const data = {
    branch: 'main',
    ahead: 0,
    behind: 0,
    upstream: null,
    status,
    unstaged: '',
    staged: '',
    branches: ['main', 'feature'],
    commits: ['1234567 test'],
    commitGraph: [],
  }
  const requests = []
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (request.isNavigationRequest())
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><style>${css}</style><div id="root"></div><script type="module" src="/fixture.js"></script>`,
      })
    if (path === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: js })
    if (path === '/api/files/edit') return route.fulfill({ json: { content, sha256: 'test' } })
    if (path === '/api/editor/lsp') return route.fulfill({ json: { status: { state: 'ready', name: 'fixture' }, diagnostics: [] } })
    if (path === '/api/git' && url.searchParams.get('action') === 'data') return route.fulfill({ json: { data } })
    if (path === '/api/git/content') {
      const body = request.postDataJSON()
      requests.push({
        pane: body.pane,
        bytes: request.postDataBuffer().length,
        file: body.selectedFilePath,
        branch: body.data.branches[body.branchIndex],
        commit: body.data.commits[body.commitIndex],
      })
      return route.fulfill({
        json: {
          content:
            body.pane === 2
              ? 'diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1 +1 @@\n-old\n+new\n'
              : 'fixture detail ' + body.pane + ' ' + (body.data.branches[body.branchIndex] ?? ''),
        },
      })
    }
    if (path === '/api/review') return route.fulfill({ json: { sequence: 0 } })
    return route.fulfill({ json: { turns: [] } })
  })
  await page.goto('http://localhost/editor')
  const area = page.locator('[data-editor-buffer]')
  await area.waitFor()
  await page.locator('[data-editor-highlight=on]').waitFor()
  console.log(
    'Editor',
    await area.evaluate(async (node) => {
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
      const times = []
      await frame()
      for (let i = 1; i <= 30; i++) {
        const start = performance.now()
        node.scrollTop = i * 160
        await frame()
        times.push(performance.now() - start)
      }
      times.sort((a, b) => a - b)
      return { elements: document.querySelectorAll('*').length, medianFrameMs: times[15], p95FrameMs: times[28] }
    }),
  )
  const checkRow = async (number, text) => {
    const numberNode = page.locator('[data-editor-gutter] > div > div').filter({ hasText: new RegExp('^' + number + '$') })
    const row = page.locator('[data-editor-highlight] > div > div').filter({ hasText: text }).first()
    await row.waitFor()
    const gutter = await numberNode.boundingBox()
    const code = await row.boundingBox()
    const box = await area.boundingBox()
    assert.ok(Math.abs(gutter.y - code.y) < 1 && code.y >= box.y && code.y < box.y + box.height, 'gutter and code stay aligned in view')
  }
  assert.ok((await page.locator('[data-editor-gutter] > div > div').count()) < 200)
  await checkRow(241, 'const value240 = 240')
  assert.equal(
    await page.evaluate(() => {
      const edits = Array.from({ length: 12000 }, (_, line) => ({
        range: { start: { line, character: 1 }, end: { line, character: 3 } },
        newText: String(line),
      }))
      return window.applyTextEdits(Array(12000).fill('a😀b').join('\n'), edits) === edits.map((_, i) => 'a' + i + 'b').join('\n')
    }),
    true,
  )
  await area.evaluate((node) => {
    node.focus()
    node.setSelectionRange(node.value.length, node.value.length)
    node.scrollTop = node.scrollHeight
  })
  await page.keyboard.type('0')
  await page.getByText(/Ln 12000, Col/).waitFor()
  await page.locator('[data-editor-highlight=on]').waitFor()
  assert.ok((await area.inputValue()).endsWith('119990'))
  await checkRow(12000, 'const value11999 = 119990')
  await page.setViewportSize({ width: 800, height: 500 })
  await area.evaluate((node) => {
    node.scrollTop = 0
  })
  await checkRow(1, 'const value0 = 0')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('http://localhost/git')
  await page.waitForFunction(() => performance.getEntriesByType('resource').some((e) => e.name.includes('/api/git/content')))
  console.log(
    'Git',
    requests[0],
    'data response to content request (ms)',
    await page.evaluate(() => {
      const entries = performance.getEntriesByType('resource')
      return entries.find((e) => e.name.includes('/api/git/content')).startTime - entries.find((e) => e.name.includes('action=data')).responseEnd
    }),
  )
  assert.equal(requests[0].file, status[0].path)
  assert.ok(requests[0].bytes < 1024)
  await page.keyboard.press('3')
  await page.getByText('fixture detail 3 main').waitFor()
  await page.keyboard.press('ArrowDown')
  await page.getByText('fixture detail 3 feature').waitFor()
  assert.equal(requests.at(-1).branch, 'feature')
  await page.keyboard.press('4')
  await page.getByText('fixture detail 4').waitFor()
  assert.equal(requests.at(-1).commit, '1234567 test')
  await page.keyboard.press('1')
  await page.getByText('fixture detail 1').waitFor()
  assert.equal(requests.at(-1).pane, 1)
  const beforeBurst = requests.length
  await page.keyboard.press('4')
  await page.keyboard.press('1')
  await page.keyboard.press('3')
  await page.getByText('fixture detail 3 feature').waitFor()
  assert.deepEqual(
    requests.slice(beforeBurst).map((request) => request.pane),
    [3],
  )
  assert.ok(requests.every((request) => request.bytes < 1024))
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
