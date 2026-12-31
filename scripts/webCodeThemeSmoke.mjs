import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
const bundle = async (contents) =>
  (
    await build({
      stdin: { contents, loader: 'tsx', resolveDir: process.cwd() },
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      jsx: 'automatic',
      tsconfig: 'tsconfig.json',
      loader: { '.wasm': 'dataurl' },
      define: { 'process.env.NODE_ENV': '"production"', 'process.browser': 'true' },
    })
  ).outputFiles[0].text
const js = await bundle(`
import {createRoot} from 'react-dom/client'
import {CodeThemeProvider} from './components/CodeThemeContext'
import Toggle from './components/CodeThemeToggle'
import {CodeViewer,FencedCodeBlock,DiffView} from './components/CodeRenderers'
import {PierrePatchDiffView} from './components/PierreDiffView'
import {CODE_THEMES} from './lib/codeThemes'
window.themes=CODE_THEMES
const code='const x = 2;'
createRoot(document.querySelector('#root')).render(<CodeThemeProvider><Toggle/><CodeViewer code={code} language="typescript" showLineNumbers/><FencedCodeBlock codeString={code} language="ts"/><DiffView oldStr="const x = 1;" newStr={code} filePath="a.ts"/><PierrePatchDiffView presentation={{diffStyle:'split'}} patch={'diff --git a/a.ts b/a.ts\\n--- a/a.ts\\n+++ b/a.ts\\n@@ -1 +1 @@\\n-const x = 1;\\n+const x = 2;\\n'}/><CodeViewer code={'x'.repeat(51000)}/></CodeThemeProvider>)`)
const worker = await bundle("import '@pierre/diffs/worker/worker.js'")
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined) })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (r) => {
    const path = new URL(r.request().url()).pathname
    if (r.request().isNavigationRequest())
      return r.fulfill({
        contentType: 'text/html',
        body:
          '<style>' +
          readFileSync('app/globals.css', 'utf8').replace(/^@import[^;]+;/gm, '') +
          '</style><div id="root"></div><script type="module" src="/fixture.js"></script>',
      })
    if (path === '/fixture.js' || path.endsWith('/worker.js')) return r.fulfill({ contentType: 'text/javascript', body: path === '/fixture.js' ? js : worker })
    return r.fulfill({ status: 404 })
  })
  await page.goto('http://fixture.test')
  const keywords = page.getByText('const', { exact: true })
  const seen = new Set()
  for (const { label, id } of await page.evaluate(() => window.themes)) {
    await page.getByRole('button', { name: /Code syntax theme/ }).click()
    await page.getByText(label, { exact: true }).click()
    await page.getByRole('button', { name: 'Code syntax theme: ' + label, exact: true }).waitFor()
    await keywords.nth(5).waitFor()
    const colors = await keywords.evaluateAll((els) => els.map((e) => getComputedStyle(e).color))
    assert.equal(new Set(colors).size, 1, label)
    seen.add(colors[0])
    const backgrounds = await page.evaluate(() => Array.from(document.querySelectorAll('pre,diffs-container'), (e) => getComputedStyle(e).backgroundColor))
    assert.equal(backgrounds.length, 5, label)
    assert.equal(new Set(backgrounds).size, 1, label)
    assert.notEqual(backgrounds[0], 'rgba(0, 0, 0, 0)', label)
    assert.equal(await page.evaluate(() => localStorage.getItem('code-theme')), id)
  }
  assert.ok(seen.size > 1)
  assert.deepEqual(errors, [])
  console.log('Code picker matched viewer, fence, large plain block, unified and split diffs')
} finally {
  await browser.close()
}
