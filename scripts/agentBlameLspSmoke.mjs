// `brumby lsp` end to end: the real launcher spawns the language server,
// a stand-in daemon answers blame and cost, and an LSP client asks for a hover
// on an agent's line, a hover on a committed line, and code lenses. With no
// daemon the server says so once and answers nothing rather than failing.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { fileURLToPath, pathToFileURL } from 'node:url'

const FILE = '/repo/src/tabs.ts'
const now = Date.now()
const blame = {
  file: FILE,
  relPath: 'src/tabs.ts',
  repoRoot: '/repo',
  totalLines: 6,
  truncated: false,
  lines: [],
  segments: [
    {
      start: 1,
      end: 3,
      edit: {
        id: 1,
        provider: 'codex',
        sessionId: 'codex-a',
        sessionKey: 'codex:codex-a',
        sessionTitle: 'Fix tab double render',
        sessionCwd: '/repo',
        messageUuid: 'a1',
        timestampMs: now - 2 * 3_600_000,
        tool: 'apply_patch',
        kind: 'patch',
        prompt: 'switching tabs restores the scroll position before the strip has laid out, fix it',
        model: 'gpt-5-codex',
      },
    },
  ],
  commitSegments: [{ start: 0, end: 5, sha: '0123456789abcdef', author: 'Ada', summary: 'Initial tabs', authorTime: null }],
  editsConsidered: 1,
  attributedLines: 3,
}
const cost = {
  path: 'src/tabs.ts',
  exists: true,
  edits: 2,
  unpricedEdits: 0,
  spent: 4.2,
  surviving: 3.15,
  discarded: 1.05,
  rewrites: 1,
  lines: 6,
  attributedLines: 3,
  sessions: 1,
  topModel: 'gpt-5-codex',
  topProvider: 'codex',
  byModel: {},
}
const asked = []
const daemon = createServer((request, response) => {
  const url = new URL(request.url, 'http://x')
  asked.push(url.pathname)
  response.setHeader('content-type', 'application/json')
  if (url.pathname === '/api/version') return response.end(JSON.stringify({ name: 'brumby', version: 'test' }))
  if (url.pathname === '/api/provenance/blame' && url.searchParams.get('file') === FILE) return response.end(JSON.stringify(blame))
  if (url.pathname === '/api/line-cost') return response.end(JSON.stringify({ file: cost }))
  response.statusCode = 404
  response.end(JSON.stringify({ error: 'not found' }))
})
await new Promise((resolve) => daemon.listen(0, '127.0.0.1', resolve))
const port = daemon.address().port
const launcher = fileURLToPath(new URL('../bin/brumby.mjs', import.meta.url))

function client(url) {
  const child = spawn(process.execPath, [launcher, 'lsp', '--url', url], { stdio: ['pipe', 'pipe', 'inherit'] })
  let buffer = Buffer.alloc(0)
  const waiting = new Map()
  const notes = []
  child.stdout.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk])
    for (;;) {
      const end = buffer.indexOf('\r\n\r\n')
      if (end < 0) return
      const length = Number(/Content-Length: (\d+)/.exec(buffer.subarray(0, end).toString())[1])
      if (buffer.length < end + 4 + length) return
      const message = JSON.parse(buffer.subarray(end + 4, end + 4 + length).toString())
      buffer = buffer.subarray(end + 4 + length)
      if (message.id !== undefined && waiting.has(message.id)) {
        waiting.get(message.id)(message)
        waiting.delete(message.id)
      } else notes.push(message)
    }
  })
  let next = 1
  const write = (message) => {
    const body = JSON.stringify({ jsonrpc: '2.0', ...message })
    child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
  }
  return {
    notes,
    request: (method, params) =>
      new Promise((resolve, reject) => {
        const id = next++
        waiting.set(id, resolve)
        write({ id, method, params })
        setTimeout(() => reject(new Error(`${method} timed out`)), 15_000)
      }),
    notify: (method, params) => write({ method, params }),
    close: async () => {
      write({ id: 999, method: 'shutdown' })
      write({ method: 'exit' })
      await new Promise((resolve) => child.on('exit', resolve))
    },
  }
}

const uri = pathToFileURL(FILE).href
const lsp = client(`http://127.0.0.1:${port}`)
const init = await lsp.request('initialize', { processId: process.pid, rootUri: 'file:///repo', capabilities: {} })
assert.equal(init.result.capabilities.hoverProvider, true)
assert(init.result.capabilities.codeLensProvider, 'no code lens capability')
lsp.notify('initialized', {})
lsp.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'typescript', version: 1, text: '' } })
// An agent's line: who, when, the prompt, the file's cost.
const hover = (await lsp.request('textDocument/hover', { textDocument: { uri }, position: { line: 2, character: 4 } })).result
assert(hover, 'no hover on an agent-written line')
const text = hover.contents.value
assert(text.includes('**Codex (gpt-5-codex)** wrote lines 2–4 2h ago') && text.includes('Fix tab double render'), text)
assert(text.includes('> switching tabs restores the scroll position'), 'the prompt is missing')
assert(text.includes('$4.20 spent on this file · 75% kept · 1 rewrite'), 'the cost is missing')
assert(text.includes('brumby session read codex-a'))
// A line no agent wrote: the commit that did.
const committed = (await lsp.request('textDocument/hover', { textDocument: { uri }, position: { line: 5, character: 0 } })).result
assert(committed.contents.value.includes('No agent session wrote this line') && committed.contents.value.includes('01234567 by Ada'), committed.contents.value)
// Lenses: one per agent run, at its first line.
const lenses = (await lsp.request('textDocument/codeLens', { textDocument: { uri } })).result
assert.equal(lenses.length, 1)
assert.equal(lenses[0].range.start.line, 1)
assert(lenses[0].command.title.startsWith('◆ Codex · 2h ago · switching tabs'), lenses[0].command.title)
// Cached: two hovers and a lens read the blame once.
assert.equal(asked.filter((p) => p === '/api/provenance/blame').length, 1, `blame was re-read: ${asked.join(' ')}`)
// A save drops the cache.
lsp.notify('textDocument/didSave', { textDocument: { uri } })
await lsp.request('textDocument/hover', { textDocument: { uri }, position: { line: 2, character: 0 } })
assert.equal(asked.filter((p) => p === '/api/provenance/blame').length, 2, 'a save did not refresh the blame')
await lsp.close()

// No daemon: one message, null answers.
const closed = createServer()
await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve))
const deadPort = closed.address().port
await new Promise((resolve) => closed.close(resolve))
const orphan = client(`http://127.0.0.1:${deadPort}`)
await orphan.request('initialize', { capabilities: {} })
assert.equal((await orphan.request('textDocument/hover', { textDocument: { uri }, position: { line: 2, character: 0 } })).result, null)
assert.deepEqual(await orphan.request('textDocument/codeLens', { textDocument: { uri } }).then((r) => r.result), [])
assert.equal(orphan.notes.filter((note) => note.method === 'window/showMessage').length, 1, 'the missing daemon was not reported exactly once')
await orphan.close()
daemon.close()
console.log('Agent blame LSP: hover names the session, prompt and cost; lenses mark agent runs; blame cached until save; a missing daemon is reported once.')
