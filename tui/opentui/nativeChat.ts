import { chatModels, resolveChatModel } from './nativeChatModel'
import { sessionCommands, type ChatReads } from './nativeChatSessions'
import { chatCompletion } from './nativeChatCompletion'
import { parseArgs } from 'node:util'
import { bold, fg, StyledText, CliRenderEvents, TextareaRenderable, TextRenderable, createCliRenderer, type CliRenderer } from '@opentui/core'
import { isAgentProvider } from '../../lib/provider'
import type { AgentProvider, Session } from '../../lib/types'
import { prepareComposerTurnRequest } from '../../lib/composerSubmission'
import { createSseFrameReader, type SseFrame } from '../../lib/composerStream'
import { createLiveTurnFeed } from '../../lib/liveTurnFeed'
import { extractPendingPermission, extractPermissionReply, type PendingPermission } from '../../lib/permissions'
import { chatTheme, clean, liveText, print, printPrompt, transcript } from './nativeChatTranscript'
import { installPluginBlocks } from '../../lib/plugins/blockContributionsHost'
import { formatTranscriptCard } from '../format'
import type { ThreadedMessage } from '../../lib/threading'

type Options = { provider?: AgentProvider; sessionId?: string; providerInstanceId?: string }
type Service = ChatReads &
  Pick<
    typeof import('../../lib/tui/service'),
    'readTuiSessionMetadata' | 'createTuiSession' | 'streamTuiSessionTurn' | 'interruptTuiSessionTurn' | 'runTuiSessionAction'
  >
export function chatOptions(args: string[]): Options {
  const { values } = parseArgs({ args, options: { provider: { type: 'string' }, session: { type: 'string' }, instance: { type: 'string' } } })
  if (values.provider !== undefined && !isAgentProvider(values.provider)) throw new Error('Unknown chat provider')
  if (Object.values(values).some((value) => !value?.trim())) throw new Error('Empty chat option')
  return {
    ...(values.provider ? { provider: values.provider } : {}),
    ...(values.session ? { sessionId: values.session } : {}),
    ...(values.instance ? { providerInstanceId: values.instance } : {}),
  }
}

export function mountChat(
  renderer: CliRenderer,
  target: Options & { provider: AgentProvider; cwd?: string },
  service: Service,
  history: ThreadedMessage[] = [],
) {
  let session: Session | undefined = target.sessionId ? { ...target, sessionId: target.sessionId } : undefined
  let active: { id: string; controller: AbortController; stopping: boolean } | undefined
  const approvals = new Map<string, PendingPermission>()
  let deciding = false
  let reading = false
  let model: string | undefined
  function chooseModel(value: string | undefined) {
    model = value
    note(value ? 'Model for this chat · ' + value : 'Using session defaults')
    update()
  }
  const readCommand = sessionCommands(renderer, service, target)
  const prompts: string[] = []
  let recalled = -1
  let latest: ReturnType<typeof transcript>

  let theme = chatTheme(renderer)
  const keyHints = (text: string) =>
    new StyledText(
      text.split(/(Shift\+Enter|Enter|Ctrl\+C|Tab|Esc|↑\/↓|↑↓|↑|@|\/[a-z]*)/g).map((part, i) => (i % 2 ? bold(fg(theme.cyan)(part)) : fg(theme.muted)(part))),
    )
  const note = (text: string) => print(renderer, text, theme.muted)
  const problem = (error: unknown) => print(renderer, 'Error · ' + (error instanceof Error ? error.message : String(error)), theme.red)
  const status = new TextRenderable(renderer, { height: 1, width: '100%', wrapMode: 'none', fg: theme.green })
  const preview = new TextRenderable(renderer, { height: 0, width: '100%', wrapMode: 'word', flexShrink: 0 })
  preview.on('line-info-change', () => {
    preview.scrollY = preview.maxScrollY
  })
  const input = new TextareaRenderable(renderer, {
    id: 'chat-composer',
    flexGrow: 1,
    minHeight: 1,
    width: '100%',
    wrapMode: 'word',
    placeholder: '› Message…',
    placeholderColor: theme.dim,
    focusedTextColor: theme.text,
    showCursor: true,
    keyBindings: [
      { name: 'return', action: 'submit' },
      { name: 'return', shift: true, action: 'newline' },
      { name: 'linefeed', ctrl: true, action: 'newline' },
    ],
    onSubmit: () => {
      void submit().catch(problem)
    },
  })
  const hints = new TextRenderable(renderer, { height: 1, width: '100%', wrapMode: 'none', fg: theme.muted })
  const cwd = () => session?.cwd ?? target.cwd ?? process.cwd()
  const completion = chatCompletion(renderer, input, target.provider, cwd, () => update())
  for (const child of [status, preview, completion.menu, input, hints]) renderer.root.add(child)
  input.focus()
  let previewRows = 0
  let refreshPreview: (() => void) | undefined
  const update = () => {
    if (renderer.isDestroyed) return
    const pending = approvals.values().next().value
    const state = pending ? 'Permission' : active?.stopping ? 'Stopping' : active ? 'Working' : reading ? 'Reading' : 'Ready'
    const id = session?.sessionId
    const shortId = id && id.length > 16 ? id.slice(0, 8) + '…' + id.slice(-4) : id
    const stateColor = pending || active?.stopping ? theme.red : active || reading ? theme.amber : theme.green
    status.content = new StyledText([
      bold(fg(stateColor)(state)),
      fg(theme.dim)(' · '),
      fg(theme.cyan)(clean(target.provider)),
      ...(model ? [fg(theme.pink)(' · ' + clean(model))] : []),
      fg(theme.dim)(' · ' + clean(shortId ?? 'New chat')),
    ])
    const menuRows = completion.paint()
    previewRows = active ? Math.max(1, Math.min(8, Math.floor(renderer.terminalHeight / 3), renderer.terminalHeight - 5 - menuRows)) : 0
    renderer.footerHeight = (active ? 4 + previewRows : 5) + menuRows
    preview.height = previewRows
    hints.content = keyHints(
      menuRows
        ? '↑↓ select · Enter/Tab pick · Esc close'
        : pending
          ? approvalHint(pending)
          : active
            ? 'Ctrl+C stop · Type your next draft'
            : renderer.width < 65
              ? 'Enter send · / commands · @ files'
              : 'Enter send · ↑ recall · / commands · @ files · Ctrl+C exit',
    )
  }
  const complex = (p: PendingPermission) => !!(p.questions?.length || p.plan !== undefined || p.elicitation)
  const approvalHint = (p: PendingPermission) => (complex(p) ? 'Use full TUI for this request · Ctrl+C stop' : '/allow once · /deny · Ctrl+C stop')
  function showApproval(p: PendingPermission) {
    print(renderer, [p.title, p.detail, p.command, p.diff, p.paths?.join('\n'), p.url, p.reason, p.plan].filter(Boolean).join('\n'), theme.amber)
    print(renderer, keyHints(approvalHint(p)))
  }
  async function decide(p: PendingPermission, allow: boolean) {
    if (deciding || !session || complex(p)) return
    deciding = true
    try {
      await service.runTuiSessionAction(
        { ...session, sessionId: p.sessionId ?? session.sessionId },
        { action: 'respondPermission', permissionId: p.id, response: allow ? 'once' : 'reject', provider: session.provider },
      )
      if (approvals.delete(p.id)) {
        note(allow ? 'Allowed once' : 'Denied')
        const next = approvals.values().next().value
        if (next) showApproval(next)
      }
    } finally {
      deciding = false
      update()
    }
  }
  async function submit() {
    if (reading) {
      note('Reading session · Your draft is still in the composer')
      return
    }
    if (completion.pick(true)) return
    const text = input.plainText.trim()
    if (!text) return
    if (text === '/help') {
      input.clear()
      print(
        renderer,
        keyHints(
          [
            '/ commands · @ files · ↑/↓ select · Tab complete · Esc close',
            '/model choose model · /model <name> select · /model default clear override',
            '/recent list sessions · /resume <number or ID> switch chat',
            '/find <text> search recent messages · /bookmarks · /diagnostics',
            '/new fresh chat · /history recent prompts · /git summary · /git all list files · /diff tracked changes',
            'Enter send · Shift+Enter newline · ↑/↓ recent prompts from an empty composer',
            'Ctrl+C stop turn or exit when idle · /exit quit',
            '/copy copy latest reply · /tools show full shell commands · /session show session ID',
            '/allow approve once · /deny reject',
          ].join('\n'),
        ),
      )
      return
    }
    if (text === '/history') {
      input.clear()
      note(prompts.length ? prompts.map((p, i) => i + 1 + ' · ' + p).join('\n') : 'No prompts sent yet')
      return
    }
    if (text === '/git' || text === '/git all' || text === '/diff') {
      input.clear()
      const root = cwd()
      const { showChatGit } = await import('./nativeChatGit')
      await showChatGit(renderer, root, text)
      return
    }
    if (text === '/tools') {
      input.clear()
      if (!latest.commands.length) note('No shell commands in the last turn')
      for (const command of latest.commands) print(renderer, '$ ' + command, theme.cyan)
      return
    }
    if (text === '/copy') {
      input.clear()
      const reply = latest.reply
      if (!reply) {
        note('No reply to copy')
        return
      }
      const { writeClipboard } = await import('./app/clipboard')
      await writeClipboard(clean(reply), renderer)
      note('Copied latest reply')
      return
    }
    if (text === '/session') {
      input.clear()
      note(session?.sessionId ?? 'No session yet')
      return
    }
    if (text === '/allow' || text === '/deny') {
      const pending = approvals.values().next().value
      input.clear()
      if (pending && !complex(pending)) await decide(pending, text === '/allow')
      else note('No standard permission awaiting a decision')
      return
    }
    if (active) {
      note('Turn in progress · Your draft is still in the composer')
      return
    }
    if (text === '/model' || text.startsWith('/model ')) {
      const name = text.slice(6).trim()
      input.clear()
      if (name === 'default') {
        chooseModel(undefined)
        return
      }
      reading = true
      update()
      try {
        const result = await chatModels(service, session, target)
        if (renderer.isDestroyed) return
        const models = result.models.filter((m) => m.value && clean(m.value) === m.value && !/[\n\t]/.test(m.value))
        if (name) {
          if (!models.length) note('Model list unavailable · the provider will validate this ID on send')
          chooseModel(resolveChatModel(models, name, target.provider))
        } else if (!models.length) note('Model list unavailable · /model <ID> sends an explicit model with each turn')
        else if (!input.plainText) completion.showModels(models, model ?? result.currentModel, chooseModel)
        else note('Draft kept · use /model again to choose')
      } finally {
        reading = false
        update()
      }
      return
    }
    const read = text.match(/^\/(recent|resume|find|bookmarks|diagnostics)(?:\s+([\s\S]*))?$/)
    if (read) {
      reading = true
      input.clear()
      update()
      try {
        const next = await readCommand('/' + read[1], read[2]?.trim() ?? '', session)
        if (next && !renderer.isDestroyed) {
          model = undefined
          session = next.session
          completion.reset()
          latest = transcript(renderer, next.rows)
        }
      } finally {
        reading = false
        update()
      }
      return
    }
    if (text === '/new') {
      input.clear()
      completion.reset()
      model = undefined
      session = undefined
      latest = { reply: undefined, commands: [] }
      note('New chat · ' + target.provider)
      update()
      return
    }
    if (text === '/exit' || text === '/quit') {
      renderer.destroy()
      return
    }
    const attachments = completion.attachments(text)
    completion.reset()
    prompts.push(text)
    if (prompts.length > 50) prompts.shift()
    recalled = -1
    input.clear()
    const turn = { id: crypto.randomUUID(), controller: new AbortController(), stopping: false }
    active = turn
    update()
    let feed: ReturnType<typeof createLiveTurnFeed> | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let output = false
    const showLatest = () => {
      clearTimeout(timer)
      timer = undefined
      if (renderer.isDestroyed || !feed) return
      if (feed.reply?.role === 'user') return
      const block = feed.reply?.blocks.at(-1)
      const line = feed.thought ? 'Thinking…' : block?.type === 'text' ? block.text : feed.reply ? formatTranscriptCard(feed.reply).compactSummary : 'Working…'
      preview.content = liveText(renderer, line, previewRows, feed.thought ? 'thought' : block?.type === 'text' ? 'reply' : 'tool')
      preview.scrollY = preview.maxScrollY
    }
    refreshPreview = showLatest
    const frame = ({ event, data }: SseFrame) => {
      if (event === 'heartbeat' || turn.controller.signal.aborted) return
      if (data === '[DONE]') return
      const payload = JSON.parse(data)
      if (event === 'error') throw new Error(payload?.error || 'Agent error')
      if (
        (event === 'session' || event === 'turn-accepted') &&
        session?.isPending &&
        typeof payload?.sessionId === 'string' &&
        payload.sessionId &&
        (event === 'session' || payload.sessionId !== session.sessionId)
      ) {
        session = { ...session, sessionId: payload.sessionId, isPending: false }
        update()
      }
      if ((event === 'turn-notice' || event === 'command-result') && typeof payload?.message === 'string') {
        note(payload.message)
        output = true
        return
      }
      const pending = extractPendingPermission(payload)
      if (pending) {
        approvals.set(pending.id, pending)
        if (approvals.size === 1) showApproval(pending)
        update()
        return
      }
      const answered = extractPermissionReply(payload)
      if (answered && approvals.delete(answered)) {
        const next = approvals.values().next().value
        if (next) showApproval(next)
        update()
      }
      if (event === 'bash-output' && typeof payload?.command === 'string') {
        feed?.showBash(payload.command, typeof payload.stdout === 'string' ? payload.stdout : '', typeof payload.stderr === 'string' ? payload.stderr : '')
        return
      }
      if (feed?.apply(payload) && !timer) timer = setTimeout(showLatest, 40)
    }
    try {
      session ??= await service.createTuiSession({ provider: target.provider, providerInstanceId: target.providerInstanceId, cwd: target.cwd })
      if (turn.controller.signal.aborted) return
      feed = createLiveTurnFeed(() => session!)
      update()
      printPrompt(renderer, text)
      const response = await service.streamTuiSessionTurn(
        session,
        { ...prepareComposerTurnRequest(session, { message: text, attachments }, { turnRequestId: turn.id, model }), detachOnClientAbort: false },
        turn.controller.signal,
      )
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || 'HTTP ' + response.status)
      if (!response.body) throw new Error('Missing turn stream')
      const reader = response.body.getReader()
      const decoder = new TextDecoder(),
        sse = createSseFrameReader()
      try {
        while (!turn.controller.signal.aborted) {
          const { value, done } = await reader.read()
          if (done) break
          for (const item of sse.push(decoder.decode(value, { stream: true }))) frame(item)
        }
        for (const item of sse.end(decoder.decode())) frame(item)
      } finally {
        await reader.cancel().catch(() => {})
      }
      if (!output && !feed.rows.some((row) => row.role !== 'user') && !turn.stopping)
        note('Stream ended without a visible reply. Check the session before retrying.')
    } catch (error) {
      if (!turn.controller.signal.aborted) problem(error)
      if (!feed && !renderer.isDestroyed && !input.plainText) input.setText(text)
    } finally {
      clearTimeout(timer)
      refreshPreview = undefined
      active = undefined
      approvals.clear()
      if (!renderer.isDestroyed) {
        preview.scrollY = 0
        preview.content = ''
        update()
        if (feed) latest = transcript(renderer, feed.rows, { id: turn.id, text })
        if (turn.stopping) note('Interrupted')
      }
    }
  }
  renderer.keyInput.on('keypress', (key) => {
    if (key.eventType === 'release') return
    if (!key.ctrl && !key.shift && !key.meta && completion.handle(key.name)) {
      key.preventDefault()
      key.stopPropagation()
      return
    }
    if (!key.ctrl && !key.shift && !key.meta && (key.name === 'up' || key.name === 'down') && prompts.length) {
      if (recalled !== -1 && input.plainText !== prompts[recalled]) recalled = -1
      if (recalled === -1 && (input.plainText || key.name === 'down')) return
      key.preventDefault()
      key.stopPropagation()
      const next = (recalled === -1 ? prompts.length : recalled) + (key.name === 'up' ? -1 : 1)
      recalled = next >= prompts.length ? -1 : Math.max(0, next)
      input.setText(prompts[recalled] ?? '')
      input.gotoBufferEnd()
      return
    }
    if (!key.ctrl || key.name !== 'c') return
    key.preventDefault()
    key.stopPropagation()
    const turn = active
    if (!turn) {
      if (!key.repeated) renderer.destroy()
      return
    }
    if (turn.stopping) return
    turn.stopping = true
    update()
    if (!session) {
      turn.controller.abort()
      return
    }
    void service.interruptTuiSessionTurn({ ...session, turnRequestId: turn.id }).then(
      () => turn.controller.abort(),
      (error) => {
        turn.stopping = false
        problem(error)
        update()
      },
    )
  })
  renderer.once(CliRenderEvents.DESTROY, () => active?.controller.abort())
  renderer.on('resize', update)
  renderer.on(CliRenderEvents.THEME_MODE, () => {
    theme = chatTheme(renderer)
    input.placeholderColor = theme.dim
    input.focusedTextColor = theme.text
    refreshPreview?.()
    update()
  })
  note(['Brumby', target.provider, target.cwd, '/help'].filter(Boolean).join(' · '))
  latest = transcript(renderer, history)
  update()
}

export async function runNativeChat(args: string[]) {
  const options = chatOptions(args)
  installPluginBlocks()
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Interactive chat requires a terminal')
  const service = await import('../../lib/tui/service')
  const provider = options.provider ?? (await service.readTuiProvider())
  if (provider === 'all') throw new Error('Choose an agent with brumby chat --provider <name>')
  const providerInstanceId = options.providerInstanceId ?? (!options.provider ? ((await service.readTuiProviderInstances()).selected ?? undefined) : undefined)
  const target = { provider, providerInstanceId, sessionId: options.sessionId }
  const detail = options.sessionId ? await service.readTuiSessionDetail({ ...target, sessionId: options.sessionId }) : undefined
  if (detail && !detail.info && !detail.threadedMessages.length) throw new Error('Session not found')
  const renderer = await createCliRenderer({
    screenMode: 'split-footer',
    footerHeight: 5,
    externalOutputMode: 'capture-stdout',
    consoleMode: 'disabled',
    exitOnCtrlC: false,
    useMouse: false,
  })
  try {
    mountChat(renderer, { ...target, cwd: detail?.info?.cwd ?? process.cwd() }, service, detail?.threadedMessages.slice(-20))
    await renderer.closed
  } finally {
    if (!renderer.isDestroyed) renderer.destroy()
  }
}
