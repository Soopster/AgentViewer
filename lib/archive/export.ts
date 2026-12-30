// One session as Markdown or HTML, to the clipboard, a file or a secret gist.
// Secrets are redacted before anything is written or sent.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { exportSessionToHtml } from '../export'
import { runGh } from '../github/ghRunner'
import { listViewSessionMessages } from '../sessionReads'
import type { Session, SessionMessage } from '../types'
import { buildThreadedMessages, type ThreadedMessage } from '../threading'
import { redactText } from './secrets'
import type { ArchiveExportRequest, ArchiveExportResult } from './exportTypes'

const MAX_TOOL_CHARS = 4_000

const fence = (text: string, language = '') => {
  let ticks = '```'
  while (text.includes(ticks)) ticks += '`'
  return `${ticks}${language}\n${text.replace(/\n+$/, '')}\n${ticks}`
}
const bounded = (text: string) => (text.length > MAX_TOOL_CHARS ? `${text.slice(0, MAX_TOOL_CHARS)}\n… ${text.length - MAX_TOOL_CHARS} more characters` : text)
const resultText = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part) => (typeof (part as { text?: unknown })?.text === 'string' ? (part as { text: string }).text : '')).join('\n')
      : ''

function messageMarkdown(message: ThreadedMessage, includeTools: boolean): string {
  const parts: string[] = []
  for (const block of message.blocks) {
    if (block.type === 'text') parts.push(block.text.trim())
    else if (block.type === 'slash_command') parts.push(`\`${block.command} ${block.args}\``.trim())
    else if (block.type === 'bash_input') parts.push(fence(`! ${block.command}`, 'sh'))
    else if (block.type === 'tool_thread' && includeTools) {
      const call = block as unknown as { toolUse: { name: string; input: unknown }; result: { content: unknown; is_error?: boolean } | null }
      parts.push(`**Tool: ${call.toolUse.name}**`, fence(bounded(JSON.stringify(call.toolUse.input, null, 2)), 'json'))
      const output = call.result ? resultText(call.result.content) : ''
      if (output) parts.push(fence(bounded(output)))
    }
  }
  return parts.filter(Boolean).join('\n\n')
}

export function sessionMarkdown(
  title: string,
  request: Pick<ArchiveExportRequest, 'provider' | 'sessionId' | 'includeTools'>,
  messages: SessionMessage[],
): string {
  const out = [`# ${title}`, '', `${request.provider} session \`${request.sessionId}\``]
  let lastRole = ''
  for (const message of buildThreadedMessages(messages)) {
    if (message.role === 'system') continue
    const body = messageMarkdown(message, request.includeTools)
    if (!body) continue
    if (message.role !== lastRole) out.push('', `## ${message.role === 'user' ? 'User' : 'Assistant'}`)
    out.push('', body)
    lastRole = message.role
  }
  return `${out.join('\n')}\n`
}

const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'session'

export async function exportSession(request: ArchiveExportRequest, options: { cwd?: string; messages?: SessionMessage[] } = {}): Promise<ArchiveExportResult> {
  const messages =
    options.messages ?? (await listViewSessionMessages(request.sessionId, { offset: 0, limit: 100_000 }, request.provider, request.providerInstanceId))
  if (!messages.length) throw new Error('This session has no messages to export.')
  const title = request.title?.trim() || request.sessionId
  const raw =
    request.format === 'html'
      ? exportSessionToHtml({ sessionId: request.sessionId, provider: request.provider, summary: title, lastModified: Date.now() } as Session, messages)
      : sessionMarkdown(title, request, messages)
  const { text: content, count: redacted } = redactText(raw)
  if (request.target === 'text') return { location: null, content, redacted }
  const name = `${slug(title)}-${request.sessionId.slice(0, 8)}.${request.format === 'html' ? 'html' : 'md'}`
  if (request.target === 'file') {
    const directory = path.join(options.cwd ?? /* turbopackIgnore: true */ process.cwd(), '.brumby-data', 'exports')
    await mkdir(directory, { recursive: true })
    const location = path.join(directory, name)
    await writeFile(location, content, { mode: 0o600 })
    return { location, content: null, redacted }
  }
  const directory = await mkdtemp(path.join(tmpdir(), 'brumby-gist-'))
  try {
    const file = path.join(/* turbopackIgnore: true */ directory, name)
    await writeFile(file, content, { mode: 0o600 })
    // Secret (unlisted) by default: `gh gist create` publishes publicly only with --public.
    const result = await runGh(directory, [
      'gist',
      'create',
      file,
      '--desc',
      'Brumby session export',
      ...(request.target === 'gist-public' ? ['--public'] : []),
    ])
    const location = result.stdout.trim().split('\n').at(-1) ?? ''
    if (result.code !== 0 || !location.startsWith('https://')) throw new Error(result.stderr.trim() || 'gh could not create the gist')
    return { location, content: null, redacted }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
