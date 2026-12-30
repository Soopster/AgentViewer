// The VS Code-family Agent blame extension, end to end without an editor: the
// real extension.js against a stand-in `vscode` module, the real language
// server, and a stand-in daemon. Hovers and lenses come through, a save
// refreshes, a missing daemon warns once, the .vsix is a well-formed zip that
// records this copy's server, and the command falls back in order.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { inflateRawSync } from 'node:zlib'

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
        provider: 'claude',
        sessionId: 'claude-a',
        sessionKey: 'claude:claude-a',
        sessionTitle: 'Tabs',
        sessionCwd: '/repo',
        messageUuid: 'a1',
        timestampMs: now - 3_600_000,
        tool: 'Edit',
        kind: 'edit',
        prompt: 'keep the scroll position when switching tabs',
        model: 'claude-opus-5-5',
      },
    },
  ],
  commitSegments: [],
  editsConsidered: 1,
  attributedLines: 3,
}
let blameReads = 0
const daemon = createServer((request, response) => {
  const url = new URL(request.url, 'http://x')
  response.setHeader('content-type', 'application/json')
  if (url.pathname === '/api/version') return response.end(JSON.stringify({ name: 'brumby', version: 'test' }))
  if (url.pathname === '/api/provenance/blame') {
    blameReads++
    return response.end(JSON.stringify(blame))
  }
  if (url.pathname === '/api/line-cost') return response.end(JSON.stringify({ file: null }))
  response.statusCode = 404
  response.end('{}')
})
await new Promise((resolve) => daemon.listen(0, '127.0.0.1', resolve))
const port = daemon.address().port

// ── A stand-in for the parts of the vscode API the extension uses ────────────
function fakeVscode(settings) {
  const api = { hover: null, lens: null, saved: [], configChanged: [], warnings: [], commands: new Map() }
  class EventEmitter {
    constructor() {
      this.listeners = []
    }
    get event() {
      return (listener) => {
        this.listeners.push(listener)
        return { dispose() {} }
      }
    }
    fire() {
      for (const l of this.listeners) l()
    }
    dispose() {}
  }
  class Range {
    constructor(a, b, c, d) {
      this.start = { line: a, character: b }
      this.end = { line: c, character: d }
    }
  }
  api.module = {
    EventEmitter,
    Range,
    MarkdownString: class {
      constructor(value) {
        this.value = value
      }
    },
    Hover: class {
      constructor(contents) {
        this.contents = contents
      }
    },
    CodeLens: class {
      constructor(range, command) {
        this.range = range
        this.command = command
      }
    },
    workspace: {
      getConfiguration: () => ({ get: (key) => settings[key] }),
      onDidSaveTextDocument: (listener) => {
        api.saved.push(listener)
        return { dispose() {} }
      },
      onDidChangeConfiguration: (listener) => {
        api.configChanged.push(listener)
        return { dispose() {} }
      },
    },
    languages: {
      registerHoverProvider: (_selector, provider) => {
        api.hover = provider
        return { dispose() {} }
      },
      registerCodeLensProvider: (_selector, provider) => {
        api.lens = provider
        return { dispose() {} }
      },
    },
    window: {
      showWarningMessage: (message) => {
        api.warnings.push(message)
      },
    },
    commands: {
      registerCommand: (id, run) => {
        api.commands.set(id, run)
        return { dispose() {} }
      },
    },
  }
  return api
}
const require = createRequire(import.meta.url)
const extensionPath = fileURLToPath(new URL('../editors/vscode-agent-blame/extension.js', import.meta.url))
function loadExtension(api) {
  const module = { exports: {} }
  const load = (name) => (name === 'vscode' ? api.module : require(name))
  new Function('require', 'module', 'exports', '__dirname', '__filename', readFileSync(extensionPath, 'utf8'))(
    load,
    module,
    module.exports,
    path.dirname(extensionPath),
    extensionPath,
  )
  return module.exports
}
const serverScript = fileURLToPath(new URL('../bin/brumby-lsp.mjs', import.meta.url))
const extensionDir = mkdtempSync(path.join(os.tmpdir(), 'agent-blame-ext-'))
writeFileSync(path.join(extensionDir, 'server.json'), JSON.stringify({ node: process.execPath, script: serverScript }))
const doc = (file, scheme = 'file') => ({ uri: { scheme, toString: () => (scheme === 'file' ? pathToFileURL(file).href : `${scheme}:${file}`) } })

// ── Against a daemon ─────────────────────────────────────────────────────────
const live = fakeVscode({ enabled: true, codeLens: true, url: `http://127.0.0.1:${port}`, serverCommand: [] })
const extension = loadExtension(live)
const context = { subscriptions: [], extensionPath: extensionDir }
extension.activate(context)
const hover = await live.hover.provideHover(doc(FILE), { line: 2, character: 0 })
assert(hover && hover.contents.value.includes('**Claude (claude-opus-5-5)** wrote lines 2–4'), `hover: ${JSON.stringify(hover)}`)
assert(hover.contents.value.includes('> keep the scroll position'), 'the prompt is missing')
assert.equal(hover.contents.isTrusted, false, 'hover markdown from the daemon must not be trusted (command links)')
const lenses = await live.lens.provideCodeLenses(doc(FILE))
assert.equal(lenses.length, 1)
assert.equal(lenses[0].range.start.line, 1)
assert(lenses[0].command.title.startsWith('◆ Claude · 1h ago · keep the scroll'), lenses[0].command.title)
assert.equal(await live.hover.provideHover(doc('x', 'untitled'), { line: 0, character: 0 }), null, 'an unsaved buffer was asked about')
assert.equal(blameReads, 1, 'blame was not cached between hover and lenses')
// A save tells the server, which re-reads blame next time.
let refreshed = 0
live.lens.onDidChangeCodeLenses(() => {
  refreshed++
})
for (const listener of live.saved) listener(doc(FILE))
assert.equal(refreshed, 1, 'a save did not refresh the lenses')
await live.lens.provideCodeLenses(doc(FILE))
assert.equal(blameReads, 2, 'a save did not reach the server')
for (const item of context.subscriptions) item.dispose?.()

// ── With no daemon: one warning, empty answers ──────────────────────────────
const closed = createServer()
await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve))
const deadPort = closed.address().port
await new Promise((resolve) => closed.close(resolve))
const orphan = fakeVscode({ enabled: true, codeLens: true, url: String(deadPort), serverCommand: [] })
const orphanContext = { subscriptions: [], extensionPath: extensionDir }
loadExtension(orphan).activate(orphanContext)
assert.equal(await orphan.hover.provideHover(doc(FILE), { line: 2, character: 0 }), null)
assert.deepEqual(await orphan.lens.provideCodeLenses(doc(FILE)), [])
await new Promise((resolve) => setTimeout(resolve, 200))
assert.equal(orphan.warnings.length, 1, `the missing daemon was not reported exactly once: ${JSON.stringify(orphan.warnings)}`)
// A settings change starts a new server, which reports again; the editor still warns once.
for (const listener of orphan.configChanged) listener({ affectsConfiguration: () => true })
assert.equal(await orphan.hover.provideHover(doc(FILE), { line: 2, character: 0 }), null)
await new Promise((resolve) => setTimeout(resolve, 200))
assert.equal(orphan.warnings.length, 1, `a restarted server warned again: ${JSON.stringify(orphan.warnings)}`)
for (const item of orphanContext.subscriptions) item.dispose?.()

// ── A server that cannot start is retried a few times, then left alone ──────
const spawns = path.join(extensionDir, 'spawns.log')
const counting = (tail) => [process.execPath, '-e', `require('fs').appendFileSync(${JSON.stringify(spawns)}, 'x'); ${tail}`]
const spawnCount = () => {
  try {
    return require('node:fs').readFileSync(spawns, 'utf8').length
  } catch {
    return 0
  }
}
const broken = fakeVscode({ enabled: true, codeLens: true, url: '', serverCommand: counting('process.exit(3)') })
const brokenContext = { subscriptions: [], extensionPath: extensionDir }
loadExtension(broken).activate(brokenContext)
assert.equal(await broken.hover.provideHover(doc(FILE), { line: 0, character: 0 }), null)
await new Promise((resolve) => setTimeout(resolve, 4_500))
const afterRetries = spawnCount()
assert(afterRetries >= 2 && afterRetries <= 4, `retries: ${afterRetries}`)
for (let i = 0; i < 5; i++) assert.equal(await broken.hover.provideHover(doc(FILE), { line: 0, character: 0 }), null)
await new Promise((resolve) => setTimeout(resolve, 300))
assert.equal(spawnCount(), afterRetries, 'a dead server was respawned for each hover')
for (const item of brokenContext.subscriptions) item.dispose?.()

// ── A buffer that is not a file starts nothing ──────────────────────────────
require('node:fs').rmSync(spawns, { force: true })
const idle = fakeVscode({ enabled: true, codeLens: true, url: '', serverCommand: counting('setTimeout(() => {}, 3000)') })
const idleContext = { subscriptions: [], extensionPath: extensionDir }
loadExtension(idle).activate(idleContext)
assert.equal(await idle.hover.provideHover(doc('x', 'untitled'), { line: 0, character: 0 }), null)
assert.deepEqual(await idle.lens.provideCodeLenses(doc('x', 'git')), [])
await new Promise((resolve) => setTimeout(resolve, 300))
assert.equal(spawnCount(), 0, 'a non-file buffer started the server')
for (const item of idleContext.subscriptions) item.dispose?.()

// ── The command, in order ────────────────────────────────────────────────────
const { serverCommand } = extension
assert.deepEqual(serverCommand({ get: () => ['my-lsp', '--x'] }, extensionDir), ['my-lsp', '--x'])
assert.deepEqual(serverCommand({ get: () => [] }, extensionDir), [process.execPath, serverScript])
const savedPath = process.env.PATH
process.env.PATH = ''
assert.deepEqual(serverCommand({ get: () => [] }, os.tmpdir()), ['bunx', '@soopster/brumby', 'lsp'])
process.env.PATH = savedPath

// ── The .vsix ────────────────────────────────────────────────────────────────
const { buildVsix } = await import('../bin/brumby-lsp-install.mjs')
const vsix = buildVsix({ node: '/x/node', script: '/x/lsp.mjs' })
const names = []
const files = new Map()
for (let offset = 0; vsix.data.readUInt32LE(offset) === 0x04034b50;) {
  const method = vsix.data.readUInt16LE(offset + 8)
  const size = vsix.data.readUInt32LE(offset + 18)
  const nameLength = vsix.data.readUInt16LE(offset + 26)
  const name = vsix.data.subarray(offset + 30, offset + 30 + nameLength).toString()
  const body = vsix.data.subarray(offset + 30 + nameLength, offset + 30 + nameLength + size)
  names.push(name)
  files.set(name, method === 8 ? inflateRawSync(body) : body)
  offset += 30 + nameLength + size
}
for (const name of ['[Content_Types].xml', 'extension.vsixmanifest', 'extension/package.json', 'extension/extension.js', 'extension/server.json'])
  assert(names.includes(name), `the .vsix has no ${name}: ${names}`)
assert.deepEqual(JSON.parse(files.get('extension/server.json')), { node: '/x/node', script: '/x/lsp.mjs' })
assert.equal(String(files.get('extension/extension.js')), String(require('node:fs').readFileSync(extensionPath)))
assert.match(String(files.get('extension.vsixmanifest')), /Id="agent-blame" Version="0\.1\.0" Publisher="brumby"/)

daemon.close()
console.log(
  'VS Code Agent blame: hovers and lenses through the real server, saves refresh, a missing daemon warns once, a dead server is not respawned per hover, the .vsix records its server.',
)
process.exit(0)
