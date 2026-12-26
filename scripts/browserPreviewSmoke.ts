import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { openPreview } from '../lib/browser/preview'

const app = createServer((_, res) => {
  res.setHeader('Content-Type', 'text/html')
  res.end('<input id="name"><button id="ok" onclick="this.innerText=document.querySelector(\'input\').value">Save</button>')
})
await new Promise<void>(resolve => app.listen(0, '127.0.0.1', resolve))
try {
  const address = app.address()
  assert(address && typeof address !== 'string')
  await assert.rejects(openPreview('https://example.com', () => {}), /loopback/)
  const tab = await openPreview('http://127.0.0.1:' + address.port, () => {})
  try {
    const pick = await tab.run({ op: 'pick', x: 15, y: 15 })
    assert.equal(pick.element?.selector, '#name')
    const prompt = tab.share()
    const endpoint = prompt.match(/http:\/\/127.0.0.1:\d+\//)![0]
    const authorization = prompt.match(/Bearer [\w-]+/)![0]
    const agent = (data: object) => fetch(endpoint, { method: 'POST', headers: { authorization, 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    await assert.rejects(tab.run({ op: 'click', x: 5, y: 5 }), /Take control/)
    assert.equal((await agent({ op: 'goto', url: 'https://example.com' })).status, 400)
    assert.equal((await agent({ op: 'share' })).status, 400)
    assert.equal((await agent({ op: 'fill', selector: '#name', text: 'Saved' })).status, 200)
    assert.equal((await agent({ op: 'click', selector: '#ok' })).status, 200)
    assert.match(await (await agent({ op: 'inspect' })).text(), /button.*Saved/)
    assert.ok((await tab.run({ op: 'frame' })).image)
    tab.take()
    assert.equal((await agent({ op: 'inspect' })).status, 403)
    assert.match((await tab.run({ op: 'inspect' })).tree!, /Saved/)
    console.log('Browser preview passed: pick, grant, fill, click, inspect, frame, revoke')
  } finally { tab.close() }
} finally { app.close() }
