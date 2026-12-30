// Agent blame for VS Code-family editors: a thin client for `brumby lsp`.
// The language server does all the work (finding the daemon, blame, cost, the
// hover text); this file only spawns it, speaks enough LSP to ask for hovers
// and code lenses, and hands the answers to the editor. No dependencies, so it
// installs by copying the folder (`brumby lsp install code`).
'use strict'
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const vscode = require('vscode')

const MAX_RESTARTS = 3

/** The command that starts the server, in order: setting, the install's own copy, PATH, npx. */
function serverCommand(config, extensionDir) {
  const configured = config.get('serverCommand')
  if (Array.isArray(configured) && configured.length > 0) return configured
  try {
    const installed = JSON.parse(fs.readFileSync(path.join(extensionDir, 'server.json'), 'utf8'))
    if (installed && installed.node && installed.script && fs.existsSync(installed.script)) return [installed.node, installed.script]
  } catch {
    /* not installed by `brumby lsp install` */
  }
  const onPath = (process.env.PATH || '')
    .split(path.delimiter)
    .some((dir) => dir && fs.existsSync(path.join(dir, process.platform === 'win32' ? 'brumby.cmd' : 'brumby')))
  return onPath ? ['brumby', 'lsp'] : ['npx', '-y', '@soopster/brumby', 'lsp']
}

/** One language server process and the requests in flight to it. */
class Connection {
  constructor(command, args, options) {
    this.child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], shell: process.platform === 'win32' && !path.isAbsolute(command) })
    this.buffer = Buffer.alloc(0)
    this.waiting = new Map()
    this.next = 1
    this.onNotification = options.onNotification
    this.child.stdout.on('data', (chunk) => this.receive(chunk))
    this.child.stderr.on('data', () => {})
    this.child.on('error', (error) => this.fail(error))
    this.child.on('exit', () => this.fail(new Error('Agent blame language server exited')))
  }

  receive(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk])
    for (;;) {
      const end = this.buffer.indexOf('\r\n\r\n')
      if (end < 0) return
      const match = /Content-Length:\s*(\d+)/i.exec(this.buffer.subarray(0, end).toString('ascii'))
      if (!match) {
        this.buffer = this.buffer.subarray(end + 4)
        continue
      }
      const length = Number(match[1])
      if (this.buffer.length < end + 4 + length) return
      let message = null
      try {
        message = JSON.parse(this.buffer.subarray(end + 4, end + 4 + length).toString('utf8'))
      } catch {
        /* skip */
      }
      this.buffer = this.buffer.subarray(end + 4 + length)
      if (!message) continue
      if (message.id !== undefined && this.waiting.has(message.id)) {
        const { resolve, reject } = this.waiting.get(message.id)
        this.waiting.delete(message.id)
        if (message.error) reject(new Error(message.error.message))
        else resolve(message.result)
      } else if (message.method) this.onNotification(message)
    }
  }

  write(message) {
    if (this.closed) return
    const body = JSON.stringify({ jsonrpc: '2.0', ...message })
    this.child.stdin.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`)
  }

  request(method, params) {
    if (this.closed) return Promise.reject(new Error('Agent blame language server is not running'))
    const id = this.next++
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      this.write({ id, method, params })
    })
  }

  notify(method, params) {
    this.write({ method, params })
  }

  fail(error) {
    if (this.closed) return
    this.closed = true
    for (const { reject } of this.waiting.values()) reject(error)
    this.waiting.clear()
    if (this.onExit) this.onExit(error)
  }

  stop() {
    if (this.closed) return
    this.write({ id: this.next++, method: 'shutdown' })
    this.write({ method: 'exit' })
    this.closed = true
    setTimeout(() => {
      try {
        this.child.kill()
      } catch {
        /* gone */
      }
    }, 500)
  }
}

function activate(context) {
  const lensesChanged = new vscode.EventEmitter()
  let connection = null
  let starting = null
  let restarts = 0
  let gaveUp = false
  let warned = false

  const config = () => vscode.workspace.getConfiguration('agentBlame')
  const start = () => {
    if (!config().get('enabled') || gaveUp) return Promise.resolve(null)
    if (starting) return starting
    const [command, ...args] = serverCommand(config(), context.extensionPath)
    const url = String(config().get('url') || '').trim()
    const conn = new Connection(command, url ? [...args, '--url', url] : args, {
      onNotification: (message) => {
        if (message.method === 'window/showMessage' && !warned) {
          warned = true
          void vscode.window.showWarningMessage(String((message.params && message.params.message) || 'Agent blame: Brumby is not running.'))
        }
      },
    })
    conn.onExit = () => {
      if (connection === conn) {
        connection = null
        starting = null
      }
      if (conn.stopped) return
      // A server that keeps dying is left alone until the restart command or a settings change.
      if (restarts >= MAX_RESTARTS) {
        gaveUp = true
        return
      }
      setTimeout(
        () => {
          void start()
        },
        500 * 2 ** restarts++,
      )
    }
    starting = conn
      .request('initialize', {
        processId: process.pid,
        rootUri: null,
        capabilities: {},
        initializationOptions: { codeLens: config().get('codeLens') !== false },
      })
      .then(() => {
        conn.notify('initialized', {})
        connection = conn
        lensesChanged.fire()
        return conn
      })
      .catch(() => {
        if (starting === pending) starting = null
        return null
      })
    const pending = starting
    return starting
  }
  const stop = () => {
    if (connection) {
      connection.stopped = true
      connection.stop()
    }
    connection = null
    starting = null
  }

  const ask = async (method, document, extra) => {
    if (document.uri.scheme !== 'file') return null
    const conn = await start()
    if (!conn) return null
    return conn.request(method, { textDocument: { uri: document.uri.toString() }, ...extra }).catch(() => null)
  }

  const selector = { scheme: 'file' }
  context.subscriptions.push(
    lensesChanged,
    vscode.languages.registerHoverProvider(selector, {
      async provideHover(document, position) {
        const result = await ask('textDocument/hover', document, { position: { line: position.line, character: position.character } })
        const value = result && result.contents && result.contents.value
        if (!value) return null
        const markdown = new vscode.MarkdownString(value)
        markdown.isTrusted = false
        return new vscode.Hover(markdown)
      },
    }),
    vscode.languages.registerCodeLensProvider(selector, {
      onDidChangeCodeLenses: lensesChanged.event,
      async provideCodeLenses(document) {
        if (config().get('codeLens') === false) return []
        const result = await ask('textDocument/codeLens', document, {})
        if (!Array.isArray(result)) return []
        return result.map(
          (lens) =>
            new vscode.CodeLens(new vscode.Range(lens.range.start.line, lens.range.start.character, lens.range.end.line, lens.range.end.character), {
              title: (lens.command && lens.command.title) || '',
              command: '',
            }),
        )
      },
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (connection && document.uri.scheme === 'file') connection.notify('textDocument/didSave', { textDocument: { uri: document.uri.toString() } })
      lensesChanged.fire()
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('agentBlame')) {
        stop()
        restarts = 0
        gaveUp = false
        lensesChanged.fire()
      }
    }),
    vscode.commands.registerCommand('agentBlame.restart', () => {
      stop()
      restarts = 0
      gaveUp = false
      warned = false
      void start().then(() => lensesChanged.fire())
    }),
    { dispose: stop },
  )
}

function deactivate() {}

module.exports = { activate, deactivate, serverCommand }
