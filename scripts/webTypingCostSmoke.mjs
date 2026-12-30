// A key in the web composer must not rewrite the editor or restyle the page.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

// With `:has()` on the page itself, every element added anywhere restyles all of it. Use <PageMark>.
for (const file of readdirSync('app').filter((name) => /\w\.css$/.test(name) && name !== 'themes.css')) {
  assert.deepEqual(
    readFileSync(`app/${file}`, 'utf8').match(/(?<![\w-])(?::root|html|body)[^\s,{>+~]*:has\([^)]*\)/g),
    null,
    `app/${file}: a page-level :has() rule`,
  )
}

const {
  outputFiles: [bundle],
} = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
      import { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import ContextComposer from './components/ContextComposer'
      import { PageMark } from './components/message-view/PageMark'
      const attachments = [{ id: 'one', type: 'file', path: '/a.ts', displayName: 'a.ts', contextKind: 'file' }]
      function App() {
        const [value, setValue] = useState('')
        const [marks, setMarks] = useState(2)
        window.setValue = setValue; window.setMarks = setMarks; window.value = value
        return <>{Array.from({ length: marks }, (_, i) => <PageMark key={i} name="sample" />)}
          <ContextComposer value={value} attachments={attachments} onAttachments={() => {}} onValueChange={setValue}
            onCaretChange={() => {}} onKeyDown={() => {}} onPaste={() => {}} placeholder="" /></>
      }
      createRoot(document.getElementById('root')).render(<App />)`,
  },
  bundle: true,
  format: 'iife',
  platform: 'browser',
  jsx: 'automatic',
  write: false,
  logLevel: 'silent',
  tsconfig: 'tsconfig.json',
  define: { 'process.env.NODE_ENV': '"development"' },
})
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.setContent('<style>[role=textbox] { white-space: pre-wrap }</style><div id="root"></div>')
  await page.addScriptTag({ content: bundle.text })
  const editor = page.getByRole('textbox', { name: 'Message', exact: true })
  const value = () => page.evaluate(() => window.value)
  await editor.click()
  await page.keyboard.type('a')
  await page.evaluate(() => {
    window.rewrites = 0
    new MutationObserver((records) => {
      window.rewrites += records.filter((record) => record.type === 'childList').length
    }).observe(document.querySelector('[role=textbox]'), { childList: true, subtree: true })
  })
  await page.keyboard.type(' long prompt')
  await page.keyboard.press('Home')
  await page.keyboard.type('Not ')
  assert.equal(await value(), 'Not a long prompt')
  assert.equal(await page.evaluate(() => window.rewrites), 0, 'typing leaves the editor as the browser made it')

  // What typing cannot draw by itself is still drawn.
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('next')
  assert.equal(await value(), 'Not a long prompt\nnext')
  await page.keyboard.press('ControlOrMeta+z')
  assert.equal(await editor.innerText(), 'Not a long prompt\nnex')
  await page.evaluate(() => window.setValue('see [a.ts](brumby-context://one)'))
  await page.locator('.brumby-context-chip').waitFor()
  await editor.focus()
  await page.evaluate(() => {
    const range = document.createRange()
    range.selectNodeContents(document.querySelector('[role=textbox]'))
    range.collapse(false)
    getSelection().removeAllRanges()
    getSelection().addRange(range)
  })
  await page.keyboard.type(' now')
  assert.equal(await value(), 'see [a.ts](brumby-context://one) now')
  assert.equal(await page.locator('.brumby-context-chip').count(), 1)

  // The mark stays until its last holder goes.
  const marked = () => page.evaluate(() => document.documentElement.hasAttribute('data-page-sample'))
  assert.equal(await marked(), true)
  await page.evaluate(() => window.setMarks(1))
  await page.waitForTimeout(50)
  assert.equal(await marked(), true)
  await page.evaluate(() => window.setMarks(0))
  await page.waitForTimeout(50)
  assert.equal(await marked(), false)
  console.log('web typing cost: ok')
} finally {
  await browser.close()
}
