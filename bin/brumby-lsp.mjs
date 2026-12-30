#!/usr/bin/env node
// `brumby lsp`: agent blame in any editor. A stdio language server that
// answers hovers and code lenses with which agent session wrote a line, the
// prompt behind it, and what the file cost — read from a running Brumby
// daemon (/api/provenance/blame, /api/line-cost), never computed here.
//
// Plain Node, no dependencies: editors spawn it directly. The daemon is found
// from --url, BRUMBY_URL / BRUMBY_ATTACH, the daemon records in
// ~/.brumby/daemon, or port 3000, in that order.

import { readdir, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BLAME_TTL_MS = 10_000
const MAX_LENSES = 60
const PROVIDER_NAMES = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode', copilot: 'Copilot', pi: 'Pi' }

function argValue(name) {
  const args = process.argv.slice(2)
  const index = args.indexOf(name)
  if (index >= 0) return args[index + 1] ?? null
  const inline = args.find((arg) => arg.startsWith(`${name}=`))
  return inline ? inline.slice(name.length + 1) : null
}

function normalizeUrl(value) {
  if (!value) return null
  const trimmed = String(value).trim().replace(/\/+$/, '')
  if (/^\d+$/.test(trimmed)) return `http://127.0.0.1:${trimmed}`
  return /^https?:\/\//.test(trimmed) ? trimmed : null
}

async function probe(url) {
  try {
    const response = await fetch(`${url}/api/version`, { signal: AbortSignal.timeout(1_500) })
    if (!response.ok) return false
    const body = await response.json().catch(() => null)
    return body?.name === 'brumby'
  } catch {
    return false
  }
}

let daemonUrl = null
function explicitUrl() {
  return normalizeUrl(argValue('--url')) ?? normalizeUrl(process.env.BRUMBY_URL) ?? normalizeUrl(process.env.BRUMBY_ATTACH)
}

async function findDaemon() {
  if (daemonUrl) return daemonUrl
  const explicit = explicitUrl()
  if (explicit) return (daemonUrl = explicit)
  const dir = path.resolve(process.env.BRUMBY_DAEMON_HOME || path.join(os.homedir(), '.brumby', 'daemon'))
  const candidates = []
  try {
    for (const name of await readdir(dir)) {
      if (!name.endsWith('.json')) continue
      const record = JSON.parse(await readFile(path.join(dir, name), 'utf8').catch(() => 'null'))
      const port = record?.port ?? Number(name.replace(/\.json$/, ''))
      if (Number.isFinite(port)) candidates.push(`http://127.0.0.1:${port}`)
    }
  } catch {
    // no daemon records
  }
  candidates.push('http://127.0.0.1:3000')
  for (const candidate of candidates) if (await probe(candidate)) return (daemonUrl = candidate)
  return null
}

async function getJson(pathAndQuery) {
  const url = await findDaemon()
  if (!url) throw new DaemonMissing()
  let response
  try {
    response = await fetch(`${url}${pathAndQuery}`, { signal: AbortSignal.timeout(30_000) })
  } catch {
    // Nothing answering: report it as not running, and look again next time unless it was named.
    if (!explicitUrl()) daemonUrl = null
    throw new DaemonMissing()
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok || body.error) throw new Error(body.error || `HTTP ${response.status}`)
  return body
}

class DaemonMissing extends Error {
  constructor() {
    super('Brumby is not running')
  }
}

// ── The answers ──────────────────────────────────────────────────────────────

const blames = new Map()
async function blameFor(file) {
  const cached = blames.get(file)
  if (cached && Date.now() - cached.at < BLAME_TTL_MS) return cached.value
  const value = Promise.all([
    getJson(`/api/provenance/blame?${new URLSearchParams({ file })}`),
    getJson(`/api/line-cost?${new URLSearchParams({ file, cwd: path.dirname(file) })}`)
      .then((body) => body.file ?? null)
      .catch(() => null),
  ]).then(([blame, cost]) => ({ blame, cost }))
  blames.set(file, { at: Date.now(), value })
  value.catch(() => blames.delete(file))
  return value
}

export function ago(timestampMs, now = Date.now()) {
  if (!timestampMs) return 'at an unknown time'
  const minutes = Math.max(0, Math.round((now - timestampMs) / 60_000))
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

function excerpt(text, limit) {
  if (!text) return ''
  // Harness wrappers (<local-command-stdout>, <command-name>) are markup, not what was asked.
  const flat = String(text)
    .replace(/<\/?[a-z][\w-]*(?:\s[^>]*)?>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return flat.length > limit ? `${flat.slice(0, limit - 1)}…` : flat
}

function money(value) {
  if (!(value > 0)) return '$0'
  return value < 0.01 ? '<$0.01' : `$${value.toFixed(2)}`
}

export function costPhrase(cost) {
  if (!cost) return null
  if (!(cost.spent > 0) && cost.unpricedEdits > 0) return 'cost not recorded'
  const kept = cost.spent > 0 ? `${Math.round((cost.surviving / cost.spent) * 100)}% kept` : null
  return [`${money(cost.spent)} spent on this file`, kept, cost.rewrites ? `${cost.rewrites} rewrite${cost.rewrites === 1 ? '' : 's'}` : null]
    .filter(Boolean)
    .join(' · ')
}

export function hoverMarkdown(blame, cost, line, now = Date.now()) {
  const segment = blame.segments.find((entry) => entry.start <= line && line <= entry.end)
  const costLine = costPhrase(cost)
  if (!segment) {
    const commit = blame.commitSegments?.find((entry) => entry.start <= line && line <= entry.end)
    if (!commit) return null
    return [
      `**No agent session wrote this line.** Last commit ${commit.sha.slice(0, 8)} by ${commit.author}: ${excerpt(commit.summary, 100)}`,
      costLine ? `\n_${costLine}_` : '',
    ].join('')
  }
  const edit = segment.edit
  const who = `${PROVIDER_NAMES[edit.provider] ?? edit.provider}${edit.model ? ` (${edit.model})` : ''}`
  const lines = segment.end - segment.start + 1
  return [
    `**${who}** wrote ${lines === 1 ? 'this line' : `lines ${segment.start + 1}–${segment.end + 1}`} ${ago(edit.timestampMs, now)}${edit.sessionTitle ? ` in “${excerpt(edit.sessionTitle, 80)}”` : ''}, with ${edit.tool}.`,
    edit.prompt ? `\n\n> ${excerpt(edit.prompt, 400)}` : '\n\n_The prompt was not recorded._',
    costLine ? `\n\n_${costLine}_` : '',
    `\n\n\`brumby session read ${edit.sessionId}\``,
  ].join('')
}

export function codeLenses(blame, now = Date.now()) {
  return blame.segments
    .filter((segment) => segment.end - segment.start >= 1)
    .slice(0, MAX_LENSES)
    .map((segment) => {
      const edit = segment.edit
      const title = `◆ ${PROVIDER_NAMES[edit.provider] ?? edit.provider} · ${ago(edit.timestampMs, now)}${edit.prompt ? ` · ${excerpt(edit.prompt, 70)}` : ''}`
      return { range: { start: { line: segment.start, character: 0 }, end: { line: segment.start, character: 0 } }, command: { title, command: '' } }
    })
}

// ── The protocol ─────────────────────────────────────────────────────────────

function send(message) {
  const body = JSON.stringify({ jsonrpc: '2.0', ...message })
  process.stdout.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`)
}

let lensesEnabled = true
let warnedMissing = false
function warnMissing() {
  if (warnedMissing) return
  warnedMissing = true
  send({ method: 'window/showMessage', params: { type: 2, message: 'Agent blame: Brumby is not running. Start it with `brumby --daemon` (or pass --url).' } })
}

function fileOf(uri) {
  try {
    return uri?.startsWith('file:') ? fileURLToPath(uri) : null
  } catch {
    return null
  }
}

async function handle(message) {
  const { id, method, params } = message
  const reply = (result) => {
    if (id !== undefined) send({ id, result })
  }
  const fail = (code, text) => {
    if (id !== undefined) send({ id, error: { code, message: text } })
  }
  switch (method) {
    case 'initialize':
      if (params?.initializationOptions?.codeLens === false) lensesEnabled = false
      return reply({
        capabilities: {
          textDocumentSync: { openClose: true, change: 0, save: true },
          hoverProvider: true,
          ...(lensesEnabled ? { codeLensProvider: { resolveProvider: false } } : {}),
        },
        serverInfo: { name: 'brumby-blame', version: '1' },
      })
    case 'shutdown':
      return reply(null)
    case 'exit':
      process.exit(0)
    case 'textDocument/didSave':
    case 'textDocument/didClose':
    case 'textDocument/didOpen': {
      const file = fileOf(params?.textDocument?.uri)
      if (file && method !== 'textDocument/didOpen') blames.delete(file)
      return
    }
    case 'textDocument/hover': {
      const file = fileOf(params?.textDocument?.uri)
      if (!file) return reply(null)
      try {
        const { blame, cost } = await blameFor(file)
        const value = hoverMarkdown(blame, cost, params.position.line)
        return reply(value ? { contents: { kind: 'markdown', value } } : null)
      } catch (error) {
        if (error instanceof DaemonMissing) warnMissing()
        return reply(null)
      }
    }
    case 'textDocument/codeLens': {
      const file = fileOf(params?.textDocument?.uri)
      if (!file || !lensesEnabled) return reply([])
      try {
        return reply(codeLenses((await blameFor(file)).blame))
      } catch (error) {
        if (error instanceof DaemonMissing) warnMissing()
        return reply([])
      }
    }
    default:
      if (id !== undefined && method) return fail(-32601, `Unsupported: ${method}`)
  }
}

function serve() {
  let buffer = Buffer.alloc(0)
  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk])
    for (;;) {
      const headerEnd = buffer.indexOf('\r\n\r\n')
      if (headerEnd < 0) return
      const match = /Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, headerEnd).toString('ascii'))
      if (!match) {
        buffer = buffer.subarray(headerEnd + 4)
        continue
      }
      const length = Number(match[1])
      if (buffer.length < headerEnd + 4 + length) return
      const body = buffer.subarray(headerEnd + 4, headerEnd + 4 + length).toString('utf8')
      buffer = buffer.subarray(headerEnd + 4 + length)
      let message
      try {
        message = JSON.parse(body)
      } catch {
        continue
      }
      void handle(message)
    }
  })
  process.stdin.on('end', () => process.exit(0))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) serve()
