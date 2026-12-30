import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { POST } from '../app/api/browser/route.ts'

const { outputFiles } = await build({
  stdin: {
    contents: `
    import { createRoot } from 'react-dom/client'
    import BrowserSurface from './plugins/browser/web/BrowserSurface'
    import { RecoveryView } from './plugins/session-alerts/web/RecoveryView'
    window.attachments = []
    const root = createRoot(document.getElementById('app'))
    window.showRecovery = providerInstanceId => root.render(<RecoveryView close={()=>{}} services={{
      'session-navigation': { open: row => window.opened = row.sessionId },
      'session-fleet': { selected: { sessionId: 'recover', provider: 'codex', providerInstanceId } },
      composer: { insertText: text => window.draft = text },
    }}/>)
    root.render(<BrowserSurface url={location.origin+'/demo'} onUrlChange={()=>{}} onAttachContext={a=>window.attachments.push(a)}/>)
  `,
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
  bundle: true,
  write: false,
  outdir: 'out',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
})
const server = createServer(async (req, res) => {
  if (req.url === '/api/browser') {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const result = await POST(
      new Request('http://localhost/api/browser', { method: 'POST', headers: { 'content-type': 'application/json' }, body: Buffer.concat(chunks) }),
    )
    res.writeHead(result.status, { 'content-type': 'application/json' }).end(await result.text())
  } else if (req.url === '/demo') {
    res.setHeader('Content-Type', 'text/html')
    res.end('<button id="submit" style="width:200px;height:100px" onclick="this.innerText=\'Sent\'">Send</button>')
  } else if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html')
    res.end('<link rel="stylesheet" href="/app.css"><div id="app" style="display:flex;height:700px;width:540px"></div><script src="/app.js"></script>')
  } else {
    const ext = req.url === '/app.css' ? 'css' : 'js'
    res.setHeader('Content-Type', ext === 'js' ? 'text/javascript' : 'text/css')
    res.end(outputFiles.find((file) => file.path.endsWith('.' + ext)).contents)
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true })
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => console.error(e))
  await page.goto('http://127.0.0.1:' + server.address().port)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await click('Interactive preview')
  await click('Pick')
  const canvas = page.locator('canvas')
  await canvas.click({ position: { x: 25, y: 25 } })
  await page.getByText('#submit Send').waitFor()
  await page.getByLabel('Screenshot note').fill('Check button')
  await click('Attach screenshot')
  const snapshot = await page.evaluate(() => window.attachments[0])
  assert.match(snapshot.text, /#submit.*\nCheck button/)
  assert.ok(snapshot.data.startsWith('/9j/'))
  await click('Mark')
  const box = await canvas.boundingBox()
  await page.mouse.move(box.x + 10, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(box.x + 110, box.y + 80)
  await page.mouse.up()
  await click('Attach screenshot')
  assert.ok(JSON.parse((await page.evaluate(() => window.attachments[1].text)).split('\n')[1]).width > 100)
  await click('Record')
  await canvas.click({ position: { x: 25, y: 25 } })
  await click('Share with agent')
  await page.getByText('Take control').waitFor()
  const prompt = await page.evaluate(() => window.attachments[2].text)
  const inspect = () =>
    fetch(prompt.match(/http:\/\/127.0.0.1:\d+\//)[0], {
      method: 'POST',
      headers: { authorization: prompt.match(/Bearer [\w-]+/)[0], 'Content-Type': 'application/json' },
      body: '{"op":"inspect"}',
    })
  assert.match(await (await inspect()).text(), /Sent/)
  const download = page.waitForEvent('download')
  await click('Stop & save')
  assert.equal(await (await download).failure(), null)
  await click('Take control')
  await page.getByText('Share with agent').waitFor()
  assert.equal((await inspect()).status, 403)
  await click('Exit preview')
  await page.route('**/api/turn-recovery', (route) =>
    route.fulfill({
      json: route.request().postDataJSON().dismiss
        ? []
        : [{ id: 'record', provider: 'codex', providerInstanceId: 'work', sessionId: 'recover', startedAt: 1, message: 'Original prompt', accepted: true }],
    }),
  )
  await page.evaluate(() => window.showRecovery('personal'))
  await page.getByText('Original prompt').waitFor()
  assert.equal(await page.getByText('Insert into draft').count(), 0)
  await click('Open session')
  assert.equal(await page.evaluate(() => window.opened), 'recover')
  await page.evaluate(() => window.showRecovery('work'))
  await click('Insert into draft')
  assert.equal(await page.evaluate(() => window.draft), 'Original prompt')
  await click('Dismiss')
  await click('Confirm dismissal')
  await page.getByText('No interrupted turns').waitFor()
  console.log('Web recovery: session navigation, instance guard, draft insertion and dismissal')
  console.log('Web preview: picked element, region, screenshot context, recording, interaction, agent inspection, takeover')
} finally {
  await browser?.close()
  server.close()
}
