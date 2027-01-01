import { tabStripColor } from './app/derived/tabs'
import { composerPlaceholderText } from './app/chromeText'
import { tuiGlyph, tuiIcon } from './icons'
import { chatViews, type ChatView } from './nativeChatViews'
import { chatTabs, type ChatTarget, type ChatTabs, type Tab } from './nativeChatTabs'
import { chatProviders, chooseChatProvider, providerKey, type ChatProvider } from './nativeChatProvider'
import { timeAgo } from './app/format'
import { textWidth, fitText } from './textLayout'
import { chatModels, resolveChatModel } from './nativeChatModel'
import { sessionActivityMs } from './app/sessionList'
import { recentChatSessions, sessionCommands, type ChatReads } from './nativeChatSessions'
import { chatCompletion } from './nativeChatCompletion'
import { parseArgs } from 'node:util'
import {
  type KeyEvent,
  BoxRenderable,
  bold,
  fg,
  StyledText,
  CliRenderEvents,
  TextareaRenderable,
  TextRenderable,
  createCliRenderer,
  type CliRenderer,
} from '@opentui/core'
import { getAssistantDisplayName, isAgentProvider } from '../../lib/provider'
import type { AgentProvider, Session } from '../../lib/types'
import { prepareComposerTurnRequest } from '../../lib/composerSubmission'
import { createSseFrameReader, type SseFrame } from '../../lib/composerStream'
import { createLiveTurnFeed } from '../../lib/liveTurnFeed'
import { extractPendingPermission, extractPermissionReply, type PendingPermission } from '../../lib/permissions'
import { installTuiPluginThemes } from './shell/pluginThemes'
import { setChatView, promptText, chatTheme, clean, liveText, print, printPrompt, transcript, welcome } from './nativeChatTranscript'
import { installPluginBlocks } from '../../lib/plugins/blockContributionsHost'
import { formatTranscriptCard } from '../format'
import type { ThreadedMessage } from '../../lib/threading'

type Options = { provider?: AgentProvider; sessionId?: string; providerInstanceId?: string }
type Service = ChatReads &
  Partial<Pick<typeof import('../../lib/tui/service'), 'readTuiProviderInstances' | 'readTuiCustomViews'>> &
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

export async function mountChat(
  renderer: CliRenderer,
  target: Options & { provider: AgentProvider; cwd?: string },
  service: Service,
  history: ThreadedMessage[] = [],
) {
  installTuiPluginThemes()
  const tabs = chatTabs(renderer, (entry, manager) => createChatTab(renderer, entry, service, manager))
  await tabs.open(target, history)
}

function createChatTab(renderer: CliRenderer, target: ChatTarget, service: Service, tabs: ChatTabs): Tab {
  let visible = false
  let pendingProvider: ChatProvider | undefined
  let unread: (() => Promise<void>) | undefined
  const notices: string[] = []
  const host = new BoxRenderable(renderer, { width: '100%', flexGrow: 1, flexDirection: 'column', visible: false })
  renderer.root.add(host)
  let session: Session | undefined = target.sessionId ? { ...target, sessionId: target.sessionId } : undefined
  let active: { id: string; controller: AbortController; stopping: boolean } | undefined
  const approvals = new Map<string, PendingPermission>()
  let deciding = false
  let reading = false
  let view: ChatView = { id: 'native', name: 'Native' }
  type Sent = { id: string; text: string }
  const turns: { rows: ThreadedMessage[]; sent?: Sent }[] = []
  let livePrompt: Sent | undefined
  let restoring: Promise<void> | undefined
  async function renderRows(rows: ThreadedMessage[], sent?: Sent) {
    if (rows.length || sent) turns.push({ rows, sent })
    if (turns.length > 20) turns.shift()
    if (sent) livePrompt = undefined
    latest = await transcript(renderer, rows, sent, view.spec)
  }
  async function replay() {
    for (const { rows, sent } of turns) {
      if (renderer.isDestroyed || !visible) return
      if (sent) printPrompt(renderer, sent.text, view.spec)
      latest = await transcript(renderer, rows, sent, view.spec)
    }
    if (livePrompt && visible) printPrompt(renderer, livePrompt.text, view.spec)
  }
  async function applyView(next: ChatView) {
    view = next
    reading = true
    applyTheme()
    try {
      renderer.resetSplitFooterForReplay({ clearSavedLines: false })
      note('View · ' + view.name)
      await replay()
    } finally {
      reading = false
      update()
    }
  }
  let model: string | undefined
  function chooseModel(value: string | undefined) {
    model = value
    note(value ? 'Model for this chat · ' + value : 'Using session defaults')
    update()
  }
  const readCommand = sessionCommands(renderer, service, target)
  const prompts: string[] = []
  let recalled = -1
  let latest: Awaited<ReturnType<typeof transcript>>

  let theme = chatTheme(renderer)
  const keyHints = (text: string) =>
    new StyledText(
      text
        .split(/(Shift\+Enter|Enter|Ctrl\+[CO]|Tab|Esc|↑\/↓|↑↓|↑|@|\/[a-z]*)/g)
        .map((part, i) => (i % 2 ? bold(fg(theme.cyan)(part)) : fg(theme.muted)(part))),
    )
  const note = (text: string) => {
    if (visible) print(renderer, text, theme.muted)
    else {
      notices.push(text)
      if (notices.length > 12) notices.shift()
      tabs.paint()
    }
  }
  const problem = (error: unknown) => {
    const message = 'Error · ' + (error instanceof Error ? error.message : String(error))
    if (visible) print(renderer, message, theme.red)
    else note(message)
  }
  const status = new TextRenderable(renderer, { height: 1, width: '100%', wrapMode: 'none', fg: theme.green })
  const preview = new TextRenderable(renderer, { height: 0, width: '100%', wrapMode: 'word', flexShrink: 0 })
  preview.on('line-info-change', () => {
    preview.scrollY = preview.maxScrollY
  })
  const input = new TextareaRenderable(renderer, {
    flexGrow: 1,
    minHeight: 1,
    minWidth: 0,
    wrapMode: 'word',
    placeholder: 'Ask ' + getAssistantDisplayName(target.provider) + '…',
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
  const frame = new BoxRenderable(renderer, { width: '100%', height: 3, border: ['top', 'bottom'], borderColor: theme.border2, flexDirection: 'row' })
  const prompt = new TextRenderable(renderer, { width: 2, height: 1, content: '› ', fg: theme.cyan })
  frame.add(prompt)
  frame.add(input)
  let frameFloor = 3
  function styleComposer() {
    const spec = view.spec
    const icons = spec?.composerIconSet ?? spec?.iconSet
    const glyph = spec && spec.composerPrompt !== 'auto' ? tuiGlyph(icons, spec.composerPrompt) : tuiIcon(icons, 'prompt', '›')
    prompt.content = glyph + ' '
    prompt.width = textWidth(glyph) + 1
    const rules = !spec || spec.composerBorder === 'rules'
    const bare = !rules && (spec.terminalComposer || spec.composer === 'inline')
    frameFloor = bare ? 1 : 3
    frame.border = rules ? ['top', 'bottom'] : bare ? [] : ['top', 'bottom', 'left', 'right']
    frame.borderStyle = spec?.composerBorder === 'heavy' || spec?.composerBorder === 'rounded' ? spec.composerBorder : 'single'
    frame.borderColor = spec ? (rules ? theme.muted : theme.border) : theme.border2
    frame.title = !bare && spec?.composerTitle ? ' Message ' + getAssistantDisplayName(target.provider) + ' ' : undefined
    frame.paddingX = spec ? 1 : 0
    const fill = spec ? (spec.composer === 'inline' ? theme.bg : tabStripColor(theme, spec.composerFill)) : 'transparent'
    frame.backgroundColor = fill
    input.focusedBackgroundColor = fill
    input.backgroundColor = fill
    input.placeholder = composerPlaceholderText('Ask ' + getAssistantDisplayName(target.provider) + '…', spec?.composerPlaceholder ?? 'default')
  }
  let expanded = false
  const details = new TextRenderable(renderer, { height: 0, width: '100%', wrapMode: 'word', fg: theme.muted, flexShrink: 0 })
  for (const child of [preview, details, status, completion.menu, frame, hints]) host.add(child)
  let previewRows = 0
  let refreshPreview: (() => void) | undefined
  const update = () => {
    if (renderer.isDestroyed || host.isDestroyed) return
    const strip = tabs.paint()
    if (!visible) return
    const pending = approvals.values().next().value
    const state = pending ? 'Permission' : active?.stopping ? 'Stopping' : active ? 'Working' : reading ? 'Reading' : 'Ready'
    const id = session?.sessionId
    const shortId = id && id.length > 16 ? id.slice(0, 8) + '…' + id.slice(-4) : id
    const stateColor = pending || active?.stopping ? theme.red : active || reading ? theme.amber : theme.green
    const spec = view.spec
    const hidden = spec?.hideIdleStatus && state === 'Ready'
    status.height = hidden ? 0 : 1
    const marker =
      spec && spec.composerStatusMarker !== 'auto'
        ? tuiGlyph(spec.composerIconSet ?? spec.iconSet, spec.composerStatusMarker)
        : spec?.composerStatus === 'rail'
          ? '▌'
          : '●'
    const info = [bold(fg(stateColor)(marker + ' ' + state)), fg(theme.dim)(' · '), fg(theme.cyan)(clean(providerKey(target)))]
    const toggler = !active && latest?.details.length ? (expanded ? 'Ctrl+O close' : 'Ctrl+O expand') : ''
    const available = renderer.width - (toggler ? toggler.length + 2 : 0)
    let used = textWidth(info.map((part) => part.text).join(''))
    for (const [value, color] of [
      [spec?.stripModel === false ? undefined : model, theme.pink],
      [view.spec ? view.name : undefined, theme.violet],
      [shortId ?? 'New chat', theme.dim],
      [clean(cwd()).split(/[\\/]/).pop(), theme.amber],
    ] as const) {
      if (!value) continue
      const label = clean(value)
      if (used + 3 + textWidth(label) > available && value !== model) break
      const part = fitText(label, available - used - 3).trimEnd()
      if (!part) break
      info.push(fg(color)(' · ' + part))
      used += textWidth(part) + 3
    }
    if (toggler && used + toggler.length + 1 <= renderer.width) info.push(fg(theme.muted)(toggler.padStart(renderer.width - used)))
    status.content = new StyledText(info)
    frame.width =
      spec?.composerWidth === 'reader' && spec.transcriptWidth === 'centered' ? Math.min(renderer.width, Number(spec.proseColumns) || renderer.width) : '100%'
    frame.alignSelf = 'center'
    const base = strip + frameFloor + (hidden ? 0 : 1) + 1
    const menuRows = completion.paint(base - 5 + (active ? 1 : 0))
    const room = renderer.terminalHeight - base - menuRows
    previewRows = active ? Math.max(1, Math.min(8, Math.floor(renderer.terminalHeight / 3), room)) : 0
    const size = spec?.composerSize === 'auto' && spec.compactComposer ? 'compact' : spec?.composerSize
    const growth =
      size === 'compact' ? 0 : size === 'tall' ? Math.min(10, Math.floor(renderer.terminalHeight * 0.4)) - frameFloor : Math.min(3, input.lineCount - 1)
    const extra = Math.max(0, Math.min(growth, room - previewRows - 1))
    frame.height = frameFloor + extra
    const detailRows = expanded ? Math.max(1, Math.min(10, room - extra - 1)) : 0
    details.height = detailRows
    const liveRows = active ? Math.min(previewRows, Math.max(1, preview.virtualLineCount)) : 0
    renderer.footerHeight = base + extra + liveRows + menuRows + detailRows
    preview.height = liveRows
    const help = keyHints(
      menuRows
        ? completion.paged() && renderer.width >= 56
          ? '↑↓ select · PgUp/PgDn page · Enter/Tab pick · Esc close'
          : '↑↓ select · Enter/Tab pick · Esc close'
        : expanded
          ? '↑↓ scroll · Esc close'
          : pending
            ? approvalHint(pending)
            : active
              ? 'Ctrl+C stop · Type your next draft'
              : renderer.width < 65
                ? 'Enter send · ← sessions · / help'
                : strip
                  ? 'Enter send · ← sessions · Ctrl+T new · Ctrl+N/P switch · Ctrl+W close'
                  : 'Enter send · ← sessions · ↑ recall · / commands · @ files · Ctrl+T tab',
    )
    if (hidden && !menuRows && !expanded) {
      const stats = fitText(
        [providerKey(target), spec.stripModel ? model : null, view.name, toggler].filter(Boolean).join(' · '),
        Math.max(1, renderer.width - 13),
      ).trimEnd()
      const hint = fitText(renderer.width >= 64 ? '← sessions · / commands' : '/ commands', renderer.width - textWidth(stats) - 1).trimEnd()
      const spacer = ' '.repeat(Math.max(1, renderer.width - textWidth(stats) - textWidth(hint)))
      const left = fg(theme.muted)(stats),
        right = fg(theme.cyan)(hint)
      hints.content = new StyledText(spec.stripLayout === 'hints-left' ? [right, fg(theme.dim)(spacer), left] : [left, fg(theme.dim)(spacer), right])
    } else hints.content = help
  }
  input.on('line-info-change', () => {
    if (!renderer.isDestroyed && frame.height !== frameFloor + Math.min(3, Math.max(0, input.lineCount - 1))) update()
  })
  function toggleDetails() {
    expanded = !expanded
    details.content = expanded ? latest.details.join('\n') : ''
    details.scrollY = 0
    update()
  }
  const complex = (p: PendingPermission) => !!(p.questions?.length || p.plan !== undefined || p.elicitation)
  const approvalHint = (p: PendingPermission) => (complex(p) ? 'Use full TUI for this request · Ctrl+C stop' : '/allow once · /deny · Ctrl+C stop')
  function showApproval(p: PendingPermission) {
    if (!visible) return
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
  function switchProvider(choice: ChatProvider) {
    if (providerKey(choice) === providerKey(target)) {
      pendingProvider = undefined
      note('Staying with ' + target.provider)
      update()
    } else if (active || reading) {
      pendingProvider = choice
      note('Switching to ' + providerKey(choice) + ' after this turn')
      update()
    } else {
      update()
      tabs.switchProvider(choice)
    }
  }

  async function providers(name: string) {
    const instances = await service.readTuiProviderInstances?.()
    if (!visible || input.plainText || renderer.isDestroyed) return
    const options = chatProviders(instances?.choices ?? [])
    if (name) {
      const match = options.find((o) => [providerKey(o.target), o.name].some((value) => value.toLowerCase() === name.toLowerCase()))
      if (!match) return note('Unknown provider · use /provider to choose')
      switchProvider(match.target)
    } else
      completion.showChoices(
        options.map((o) => ({ label: o.name, detail: providerKey(o.target), choose: () => switchProvider(o.target) })),
        options.findIndex((o) => providerKey(o.target) === providerKey(target)),
        'Switch provider',
      )
  }
  async function resume(row: Session) {
    const next = {
      provider: target.provider,
      providerInstanceId: row.providerInstanceId ?? target.providerInstanceId,
      sessionId: row.sessionId,
      cwd: row.cwd ?? cwd(),
      title: row.customTitle ?? row.summary,
    }
    if (tabs.focusSession(next)) {
      update()
      return
    }
    reading = true
    update()
    try {
      const detail = await service.readTuiSessionDetail({ ...row, ...next })
      if (!detail.info && !detail.threadedMessages.length) throw Error('Session not found')
      if (!renderer.isDestroyed) await tabs.open({ ...next, cwd: detail.info?.cwd ?? next.cwd }, detail.threadedMessages.slice(-20))
    } finally {
      reading = false
      update()
    }
  }
  async function recent() {
    reading = true
    update()
    try {
      const rows = await recentChatSessions(service, target)
      if (renderer.isDestroyed || input.plainText) return
      const common = rows[0]?.cwd && rows.every((row) => row.cwd === rows[0]?.cwd)
      const project = (path?: string) => clean(path?.split(/[\\/]/).pop() ?? '').replace(/\s+/g, ' ')
      const options = rows.map((row) => ({
        label: clean(promptText(row.customTitle || row.summary || row.firstPrompt || row.sessionId)).replace(/\s+/g, ' '),
        detail: [
          timeAgo(sessionActivityMs(row) || undefined) || '—',
          row.sessionId === session?.sessionId && (row.providerInstanceId ?? target.provider) === (target.providerInstanceId ?? target.provider)
            ? 'current'
            : '',
          common ? '' : project(row.cwd),
        ]
          .filter(Boolean)
          .join(' · '),
        choose: () => {
          void resume(row).catch(problem)
        },
      }))
      if (!options.length) note('No recent sessions for ' + target.provider)
      else completion.showChoices(options, 0, 'Recent sessions', common ? project(rows[0]?.cwd) : '')
    } finally {
      reading = false
      update()
    }
  }
  async function submit() {
    if (reading) {
      note('Reading session · Your draft is still in the composer')
      return
    }
    if (expanded) toggleDetails()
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
            '← sessions from an empty draft · /provider [name] switch provider or account',
            'Ctrl+T new tab · Ctrl+N next · Ctrl+P previous · Ctrl+W close',
            '/view [name] transcript style · /view native restores chat defaults',
            '/model choose model · /model <name> select · /model default clear override',
            '/recent list sessions · /resume <number or ID> switch chat',
            '/find <text> search recent messages · /bookmarks · /diagnostics',
            '/new fresh chat · /history recent prompts · /git summary · /git all list files · /diff tracked changes',
            'Enter send · Shift+Enter newline · ↑/↓ recent prompts from an empty composer',
            'Ctrl+C stop turn or exit when idle · /exit quit',
            '/copy copy latest reply · Ctrl+O toggle actions · /tools show full shell commands · /session show session ID',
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
    if (text === '/provider' || text.startsWith('/provider ')) {
      input.clear()
      await providers(text.slice(9).trim())
      return
    }
    if (active) {
      note('Turn in progress · Your draft is still in the composer')
      return
    }
    if (text === '/view' || text.startsWith('/view ')) {
      const name = text.slice(5).trim().toLowerCase()
      input.clear()
      const views = chatViews(await service.readTuiCustomViews?.())
      if (!visible || input.plainText || active) return
      if (name) {
        const match = views.find((v) => v.id === name || v.name.toLowerCase() === name)
        if (!match) return note('Unknown view · use /view to choose')
        await applyView(match)
      } else
        completion.showChoices(
          views.map((v) => ({
            label: v.name,
            detail: v.id,
            choose: () => {
              void applyView(v).catch(problem)
            },
          })),
          views.findIndex((v) => v.id === view.id),
          'Transcript view',
        )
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
          target = { ...target, title: session.customTitle ?? session.summary, providerInstanceId: session.providerInstanceId ?? target.providerInstanceId }
          completion.reset()
          turns.length = 0
          renderer.resetSplitFooterForReplay({ clearSavedLines: false })
          await renderRows(next.rows)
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
      turns.length = 0
      renderer.resetSplitFooterForReplay({ clearSavedLines: false })
      target = { ...target, title: undefined, cwd: cwd() }
      session = undefined
      latest = { reply: undefined, commands: [], details: [] }
      note('New chat · ' + target.provider)
      update()
      return
    }
    if (text === '/exit' || text === '/quit') {
      tabs.close()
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
      if (renderer.isDestroyed || !visible || !feed) return
      if (feed.reply?.role === 'user') return
      const block = feed.reply?.blocks.at(-1)
      const spec = view.spec
      const hide =
        spec &&
        (spec.cardFilter === 'prompts' ||
          (feed.thought
            ? !spec.liveReasoning || !spec.showThinking || spec.thinking === 'details-only'
            : block?.type === 'text'
              ? !spec.liveText && spec.flow !== 'stream'
              : spec.cardFilter === 'prose' || spec.showToolCalls === false))
      const line = hide
        ? 'Working…'
        : feed.thought
          ? 'Thinking…'
          : block?.type === 'text'
            ? block.text
            : feed.reply
              ? formatTranscriptCard(feed.reply).compactSummary
              : 'Working…'
      preview.content = liveText(renderer, line, previewRows, feed.thought ? 'thought' : block?.type === 'text' ? 'reply' : 'tool')
      if (preview.height !== Math.min(previewRows, Math.max(1, preview.virtualLineCount))) update()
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
      livePrompt = { id: turn.id, text }
      if (visible && !restoring) printPrompt(renderer, text, view.spec)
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
      approvals.clear()
      reading = true
      active = undefined
      try {
        if (restoring) await restoring
        const rows = feed?.rows
        if (rows && !renderer.isDestroyed) {
          const settle = async () => {
            await renderRows(rows, { id: turn.id, text })
          }
          if (visible) await settle()
          else unread = settle
        }
      } finally {
        reading = false
      }
      if (!renderer.isDestroyed) {
        preview.scrollY = 0
        preview.content = ''
        update()
        if (turn.stopping) note('Interrupted')
        if (pendingProvider && visible) {
          const choice = pendingProvider
          pendingProvider = undefined
          switchProvider(choice)
        }
      }
    }
  }
  function handleKey(key: KeyEvent) {
    if (key.name === 'left' && !key.ctrl && !key.meta && !key.shift && !key.repeated && !input.plainText && !reading && !completion.isOpen()) {
      key.preventDefault()
      key.stopPropagation()
      if (expanded) toggleDetails()
      void recent().catch(problem)
      return
    }
    if (key.eventType === 'release') return
    if (!key.ctrl && !key.shift && !key.meta && completion.handle(key.name)) {
      key.preventDefault()
      key.stopPropagation()
      return
    }
    if (
      !key.shift &&
      !key.meta &&
      !active &&
      !reading &&
      latest?.details.length &&
      ((key.ctrl && key.name === 'o') || (expanded && !key.ctrl && ['escape', 'up', 'down'].includes(key.name)))
    ) {
      key.preventDefault()
      key.stopPropagation()
      if (key.name === 'up' || key.name === 'down') details.scrollY += key.name === 'up' ? -1 : 1
      else if (!key.repeated) toggleDetails()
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
      if (!key.repeated) tabs.close()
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
  }
  const abort = () => active?.controller.abort()
  renderer.once(CliRenderEvents.DESTROY, abort)
  renderer.on('resize', update)
  function applyTheme() {
    if (!visible) return
    setChatView(renderer, view.spec)
    theme = chatTheme(renderer)
    host.backgroundColor = view.spec ? theme.bg : undefined
    prompt.fg = theme.cyan
    styleComposer()
    details.fg = theme.muted
    input.placeholderColor = theme.dim
    input.focusedTextColor = theme.text
    refreshPreview?.()
    update()
  }
  renderer.on(CliRenderEvents.THEME_MODE, applyTheme)
  return {
    target: () => ({ ...target, cwd: cwd(), sessionId: session?.sessionId }),
    label: (showProvider) =>
      (approvals.size ? '! ' : active ? '● ' : unread || notices.length ? '◆ ' : '') +
      (showProvider ? providerKey(target) + ' ' : '') +
      (session?.customTitle || target.title || (livePrompt ?? turns.at(-1)?.sent)?.text.slice(0, 80) || session?.sessionId || 'New'),
    busy: () => !!active,
    reading: () => reading,
    key: handleKey,
    async start(history, first) {
      if (first) welcome(renderer, getAssistantDisplayName(target.provider), cwd())
      else if (target.sessionId) note('Resumed · ' + (target.title || target.sessionId))
      reading = true
      try {
        await renderRows(history)
      } finally {
        reading = false
        update()
      }
    },
    show() {
      visible = true
      host.visible = true
      input.focus()
      applyTheme()
      if (turns.length || livePrompt || unread || notices.length || approvals.size) {
        const render = unread
        unread = undefined
        reading = true
        restoring = replay()
          .then(async () => {
            if (renderer.isDestroyed) return
            if (render) await render()
            for (const message of notices.splice(0)) note(message)
            const pending = approvals.values().next().value
            if (pending) showApproval(pending)
          })
          .catch(problem)
          .finally(() => {
            restoring = undefined
            reading = false
            update()
          })
        update()
      }
    },
    hide() {
      visible = false
      pendingProvider = undefined
      input.blur()
      host.visible = false
    },
    destroy() {
      renderer.off(CliRenderEvents.DESTROY, abort)
      renderer.off('resize', update)
      renderer.off(CliRenderEvents.THEME_MODE, applyTheme)
      completion.reset()
      host.destroyRecursively()
    },
  }
}

export async function runNativeChat(args: string[]) {
  const options = chatOptions(args)
  installPluginBlocks()
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Interactive chat requires a terminal')
  const service = await import('../../lib/tui/service')
  const renderer = await createCliRenderer({
    screenMode: 'split-footer',
    footerHeight: 5,
    externalOutputMode: 'capture-stdout',
    consoleMode: 'disabled',
    exitOnCtrlC: false,
    useMouse: false,
    enableMouseMovement: false,
  })
  try {
    const choice = await chooseChatProvider(renderer, options, service)
    if (!choice) return
    const target = { ...choice, sessionId: options.sessionId }
    const detail = options.sessionId ? await service.readTuiSessionDetail({ ...target, sessionId: options.sessionId }) : undefined
    if (detail && !detail.info && !detail.threadedMessages.length) throw Error('Session not found')
    await mountChat(renderer, { ...target, cwd: detail?.info?.cwd ?? process.cwd() }, service, detail?.threadedMessages.slice(-20))
    await renderer.closed
  } finally {
    if (!renderer.isDestroyed) renderer.destroy()
  }
}
