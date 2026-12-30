import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const { outputFiles } = await build({
  stdin: {
    contents: `
    import { createRoot } from 'react-dom/client'
    import { SwitchProvider } from './plugins/handoff/web/SwitchProvider'
    window.closedCount = 0
    createRoot(document.getElementById('app')).render(<SwitchProvider close={()=>window.closedCount++} services={{
      session: { session: { sessionId: 'a', provider: 'claude' } },
      handoff: { switchProvider: async ({ destination, revision }) => {
        if (!destination) return { title:'Example', cwd:'/repo', chain:['claude'], revision:'rev',
          context:'Prior discussion', providers:[{id:'personal',label:'Personal'},{id:'work',label:'Work'}] }
        if (revision !== 'rev') throw new Error('Missing revision')
        return { opened: { sessionId:'b',provider:'codex',providerInstanceId:destination,isPending:true } }
      }},
      'session-navigation': { open: target => window.opened = target },
    }}/>)
  `,
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
  bundle: true,
  write: false,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
})
const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 640 } })
  page.setDefaultTimeout(4000)
  await page.setContent('<div id="app"></div>')
  await page.addScriptTag({ content: outputFiles[0].text })
  await page.getByText('Review context').click()
  await page.getByText('Prior discussion').waitFor()
  await page.getByLabel('Destination account').selectOption({ index: 1 })
  await page.getByRole('button', { name: 'Continue with Work' }).click()
  await page.waitForFunction(() => window.opened)
  assert.deepEqual(await page.evaluate(() => [window.opened.providerInstanceId, window.opened.createdSession.isPending, window.closedCount]), ['work', true, 1])
  console.log('Web conversation switch passed')
} finally {
  await browser.close()
}
