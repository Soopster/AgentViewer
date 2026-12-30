import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

// The web editor's colours while typing: always present, equal to colouring the whole file again, and cheap.
// EDITOR_MODULE=<path> runs another copy of the editor, to compare two versions.
const editorModule = process.env.EDITOR_MODULE ?? './plugins/editor/web'
const compare = editorModule !== './plugins/editor/web'
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
    import { createRoot } from 'react-dom/client'
    import { useState } from 'react'
    import { CodeThemeProvider } from './components/CodeThemeContext'
    import { module as editor } from '${editorModule}'
    import { LiveHighlight } from './plugins/editor/web/liveHighlight'
    import { highlightCode } from './lib/codeHighlight'
    import { codeStyleToHighlightsTheme, getCodeThemeStyle } from './lib/codeThemeStyles'
    const theme = codeStyleToHighlightsTheme(getCodeThemeStyle('atom-dark'))
    const startsOf = text => { const starts = [0]; for (let at = text.indexOf('\\n'); at >= 0; at = text.indexOf('\\n', at + 1)) starts.push(at + 1); return starts }
    const shape = lines => JSON.stringify(lines.map(line => line.map(token => [token.content, token.color])))
    window.randomEdits = async (source, count) => {
      let text = source, seed = 7
      const random = limit => (seed = (seed * 1103515245 + 12345) % 2147483648) % limit
      const live = await LiveHighlight.open({ content: text, starts: startsOf(text), language: 'tsx', theme, range: [0, 50], onLater() {} })
      const pieces = ['x', '\\n', '\`', '/*', '*/', '"', '😀', '{\\n  a\\n}', '', '', ' ', '<b>']
      for (let i = 0; i < count; i++) {
        const before = text, at = random(text.length + 1), cut = random(4) ? random(3) : random(200)
        text = text.slice(0, at) + pieces[random(pieces.length)] + text.slice(at + cut)
        const starts = startsOf(text)
        let read = live.read(text, starts, 0, starts.length)
        // A render React threw away: back to the earlier text and forward again.
        if (i % 9 === 0) { live.read(before, startsOf(before), 0, 1); read = live.read(text, starts, 0, starts.length) }
        if (i % 5 && i !== count - 1) continue
        const whole = await highlightCode(text, 'tsx', theme)
        // Lines beyond the ones asked for finish in the background.
        for (let wait = 0; wait < 50 && shape(read) !== shape(whole.lines); wait++) { await new Promise(done => setTimeout(done, 5)); read = live.read(text, starts, 0, starts.length) }
        if (shape(read) !== shape(whole.lines)) return 'edit ' + i + ' differs from colouring the whole text'
      }
      live.dispose()
      return live.read(text, startsOf(text), 0, 1) === null ? 'ok' : 'a disposed buffer still answers'
    }
    window.unsupported = () => LiveHighlight.open({ content: 'x', starts: [0], language: 'gomod', theme, range: [0, 1], onLater() {} })
    const file = location.pathname.slice(1)
    function useScopedState(key, initial) { return useState(key === 'open' ? [file] : key === 'active' ? file : initial) }
    const View = editor.views.editor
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
  tsconfig: 'tsconfig.json',
  loader: { '.wasm': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'process.browser': 'true' },
})
const js = outputFiles.find((file) => file.path.endsWith('.js')).text
const css = readFileSync('app/globals.css', 'utf8').replace(/^@import[^;]+;/gm, '')
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined) })
const sample = Array.from({ length: 6000 }, (_, i) =>
  i % 6 === 0 ? `/** Note ${i} */` : i % 6 === 5 ? '' : `export const value${i}: Map<string, number> = make("text ${i}", ${i}) // why`,
).join('\n')
const files = { 'large.ts': sample, 'config.yaml': 'name: "x"\non: true # why\n', 'go.mod': 'module x\n' }
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.setDefaultTimeout(10_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (route.request().isNavigationRequest())
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><style>${css}</style><div id="root"></div><script type="module" src="/fixture.js"></script>`,
      })
    if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: js })
    if (url.pathname === '/api/files/edit') return route.fulfill({ json: { content: files[url.searchParams.get('path')], sha256: 'test' } })
    return route.fulfill({ json: { status: { state: 'ready', name: 'fixture' }, diagnostics: [] } })
  })
  await page.goto('http://localhost/large.ts')
  const area = page.locator('[data-editor-buffer]')
  await page.locator('[data-editor-highlight=on]').waitFor()
  const client = await page.context().newCDPSession(page)
  await client.send('Performance.enable')
  const busy = async () => Object.fromEntries((await client.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value])).TaskDuration
  await area.evaluate((node) => {
    node.focus()
    const at = node.value.indexOf('make("text 7"')
    node.setSelectionRange(at, at)
  })
  await page.waitForTimeout(400)
  const start = await busy()
  const coloured = await area.evaluate(async (node) => {
    let on = 0
    for (const key of 'const next = "typed"; run(next) // and so on') {
      document.execCommand('insertText', false, key)
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      if (document.querySelector('[data-editor-highlight=on]')) on++
      await new Promise((done) => setTimeout(done, 110))
    }
    return on
  })
  await page.waitForTimeout(400)
  const perKey = (((await busy()) - start) * 1000) / 44
  console.log(`6,000 lines, 44 keys: coloured on ${coloured} of 44 frames, ${perKey.toFixed(1)} ms of main thread a key`)
  if (!compare) {
    assert.equal(coloured, 44, 'text never loses its colours while typing')
    const colours = await page
      .locator('[data-editor-highlight=on] > div > div')
      .filter({ hasText: 'typed' })
      .first()
      .evaluate((row) => Object.fromEntries([...row.children].map((span) => [span.textContent.trim(), span.style.color])))
    assert.notEqual(colours.const, colours.next, 'what was typed is coloured')
    assert.equal(await page.evaluate((source) => window.randomEdits(source, 200), sample.split('\n').slice(0, 60).join('\n')), 'ok')
    assert.equal(await page.evaluate(() => window.unsupported()), null)
    // Far from where the file was opened, and after an edit that recolours all that follows.
    await area.evaluate((node) => {
      node.setSelectionRange(0, 0)
      document.execCommand('insertText', false, '/* ')
      node.scrollTop = node.scrollHeight
    })
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll('[data-editor-highlight=on] > div > div')].filter((row) => row.textContent.includes('value5'))
      return rows.length > 20 && rows.length < 200
    })
    await page.goto('http://localhost/config.yaml')
    await page.locator('[data-editor-highlight=on]').waitFor()
    await page.goto('http://localhost/go.mod')
    await area.waitFor()
    await page.waitForTimeout(300)
    assert.equal(await page.locator('[data-editor-highlight=off]').count(), 1, 'a language without a lexer stays readable')
    assert.notEqual(await area.evaluate((node) => getComputedStyle(node).color), 'rgba(0, 0, 0, 0)')
    assert.deepEqual(errors, [])
    console.log('Web editor highlight smoke passed')
  }
} finally {
  await browser.close()
}
