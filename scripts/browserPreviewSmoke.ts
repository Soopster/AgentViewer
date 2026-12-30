import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { openPreview } from '../lib/browser/preview'

const app = createServer((_, res) => {
  res.setHeader('Content-Type', 'text/html')
  res.end(
    '<input id="name"><button id="ok" onclick="this.innerText=document.querySelector(\'input\').value">Save</button><script>document.modelContext.registerTool({ name: "rename", description: "Rename", inputSchema: { type: "object" }, execute: async ({ to, size }) => { ok.innerText = to; return { content: [{ type: "text", text: "x".repeat(size || 1) }] } } })</script>',
  )
})
await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve))
try {
  const address = app.address()
  assert(address && typeof address !== 'string')
  await assert.rejects(
    openPreview('https://example.com', () => {}),
    /loopback/,
  )
  const tab = await openPreview('http://127.0.0.1:' + address.port, () => {})
  try {
    const pick = await tab.run({ op: 'pick', x: 15, y: 15 })
    assert.equal(pick.element?.selector, '#name')
    const prompt = tab.share()
    const endpoint = prompt.match(/http:\/\/127.0.0.1:\d+\//)![0]
    const authorization = prompt.match(/Bearer [\w-]+/)![0]
    const agent = (data: object) =>
      fetch(endpoint, { method: 'POST', headers: { authorization, 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    await assert.rejects(tab.run({ op: 'click', x: 5, y: 5 }), /Take control/)
    assert.equal((await agent({ op: 'goto', url: 'https://example.com' })).status, 400)
    assert.equal((await agent({ op: 'share' })).status, 400)
    assert.equal((await agent({ op: 'fill', selector: '#name', text: 'Saved' })).status, 200)
    assert.equal((await agent({ op: 'click', selector: '#ok' })).status, 200)
    assert.match(await (await agent({ op: 'inspect' })).text(), /button.*Saved/)
    assert.deepEqual(
      (await (await agent({ op: 'tools' })).json()).tools.map((tool: { name: string }) => tool.name),
      ['rename'],
    )
    assert.deepEqual((await (await agent({ op: 'call', name: 'rename', input: { to: 'Renamed' } })).json()).result, { content: [{ type: 'text', text: 'x' }] })
    assert.match(await (await agent({ op: 'inspect' })).text(), /button.*Renamed/)
    const long = (await (await agent({ op: 'call', name: 'rename', input: { to: 'Saved', size: 50_000 } })).json()).result
    assert.ok(typeof long === 'string' && long.length < 17_000 && long.endsWith('(cut short)'), 'a page answer is bounded and says so')
    assert.equal((await agent({ op: 'call', name: 'missing' })).status, 400)
    await assert.rejects(tab.run({ op: 'call', name: 'rename' }), /Take control/)
    assert.ok((await tab.run({ op: 'frame' })).image)
    tab.take()
    assert.equal((await agent({ op: 'inspect' })).status, 403)
    assert.match((await tab.run({ op: 'inspect' })).tree!, /Saved/)
    console.log('Browser preview passed: pick, grant, fill, click, inspect, page tools, frame, revoke')
  } finally {
    tab.close()
  }
} finally {
  app.close()
}
