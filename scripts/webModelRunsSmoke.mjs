import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const { outputFiles } = await build({
  stdin: {
    contents: `
    import { createRoot } from 'react-dom/client'
    import { module as plugin } from './plugins/model-runs/web'
    import { webModelRuns } from './components/shell/modelRunsService'
    const View = plugin.views['model-runs']
    createRoot(document.getElementById('app')).render(<View placement="overlay" instanceId="fixture"
      services={{repository:{cwd:'/repo'},'model-runs':webModelRuns}} />)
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
  const page = await browser.newPage({ viewport: { width: 390, height: 700 } })
  page.setDefaultTimeout(4500)
  let run
  let stages = 0
  await page.route('http://localhost/**', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ contentType: 'text/html', body: '<div id="app"></div>' })
    const req = route.request().postDataJSON()
    const accounts = ['codex', 'work'].map((id) => ({ id, label: id }))
    if (req.action === 'list') return route.fulfill({ json: { board: { accounts, runs: run ? [run] : [] } } })
    if (req.action === 'models') return route.fulfill({ json: { models: ['fast', 'large'] } })
    if (req.action === 'review') return route.fulfill({ json: { review: { revision: 'rev', files: 1, diff: '+ change' } } })
    if (req.action === 'start')
      run = {
        id: 'id',
        root: req.cwd,
        base: '12345678',
        branch: 'main',
        prompt: req.prompt,
        started: Date.now(),
        settled: true,
        candidates: req.choices.map((c) => ({ ...c, finished: Date.now(), status: 'complete', files: 1, path: '/repo/' + c.account })),
      }
    if (req.action === 'stage' && req.revision === 'rev') {
      stages++
      run.staged = req.index
    }
    await route.fulfill({ json: { run } })
  })
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: outputFiles[0].text })
  await page.getByLabel('Shared prompt').fill('Implement caching')
  await page.getByText('List models').first().click()
  await page.getByLabel('Choose model 1').selectOption('fast')
  await page.getByLabel('Model 2', { exact: true }).fill('large')
  await page.getByText('Run 2 models').click()
  await page.getByText('large', { exact: true }).click()
  await page.getByText('Review diff').click()
  await page.getByText('+ change').waitFor()
  await page.getByText('Stage this result').click()
  assert.equal(stages, 0)
  await page.getByText('Confirm stage on main').click()
  await page.getByText(/Result 2 staged/).waitFor()
  assert.equal(stages, 1)
  assert.equal(run.root, '/repo')
  assert.equal(run.prompt, 'Implement caching')
  assert.equal(run.candidates[0].model, 'fast')
  console.log('Web model comparison passed')
} finally {
  await browser.close()
}
