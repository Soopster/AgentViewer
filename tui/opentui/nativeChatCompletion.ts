import { bold, fg, StyledText, TextRenderable, type CliRenderer, type TextareaRenderable } from '@opentui/core'
import { filterSlashCommands, getSlashCommandSuggestions, type SlashCommandSuggestion } from '../../lib/slashCommands'
import type { AgentProvider, SendAttachment, SessionModelInfo } from '../../lib/types'
import { activeMentionAttachments, detectMentionAtCursor } from './app/composerInput'
import { chatTheme, clean } from './nativeChatTranscript'
import { fitText, textWidth } from './textLayout'

const local: SlashCommandSuggestion[] = [
  { command: '/help', description: 'Show chat shortcuts' },
  { command: '/new', description: 'Start a fresh chat' },
  { command: '/provider', argumentHint: '[name]', description: 'Switch provider or account' },
  { command: '/model', argumentHint: '[name]', description: 'Choose a model' },
  { command: '/view', argumentHint: '[name]', description: 'Change transcript style' },
  { command: '/history', description: 'List recent prompts' },
  { command: '/recent', description: 'List recent sessions' },
  { command: '/resume', argumentHint: '<number or ID>', description: 'Switch conversation' },
  { command: '/find', argumentHint: '<text>', description: 'Search recent saved messages' },
  { command: '/bookmarks', description: 'Show recent bookmarked messages' },
  { command: '/diagnostics', description: 'Show model and session details' },
  { command: '/git', argumentHint: '[all]', description: 'Summarize changes or list all paths' },
  { command: '/diff', description: 'Preview staged and unstaged changes' },
  { command: '/copy', description: 'Copy latest reply' },
  { command: '/tools', description: 'Show full commands' },
  { command: '/session', description: 'Show session ID' },
  { command: '/allow', description: 'Approve once' },
  { command: '/deny', description: 'Reject request' },
  { command: '/exit', description: 'Exit chat' },
]
const native: Partial<Record<AgentProvider, string[]>> = {
  codex: ['status', 'compact', 'review', 'permissions', 'rename', 'goal', 'skills', 'hooks', 'init', 'ps', 'subagents', 'apps', 'plugins', 'memories'],
  claude: ['compact', 'context', 'usage', 'status', 'cost', 'review', 'init'],
  opencode: ['compact', 'models', 'summarize', 'init'],
  copilot: ['mode'],
  pi: ['thinking', 'compact', 'name'],
}
type Choice = { label: string; detail: string; file?: SendAttachment; record?: () => void; choose?: () => void }
async function files(cwd: string, query: string): Promise<Choice[]> {
  const [{ listProjectFiles }, { runGitCommand }, { filterComposerMentionFilesAsync }, { readFrecencyScores, frecencyPrefix, frecencyKey, recordFrecencyUse }] =
    await Promise.all([
      import('../../lib/projectFiles'),
      import('../../lib/gitNodeProvider'),
      import('./composerMentionWorkerClient'),
      import('../../lib/tuiFrecency'),
    ])
  const entries = await listProjectFiles(cwd, runGitCommand)
  const matches = await filterComposerMentionFilesAsync(entries, query, 12, Object.fromEntries(readFrecencyScores()), frecencyPrefix(cwd))
  return matches
    .filter((entry) => clean(entry.path) === entry.path && !/[\n\t]/.test(entry.path))
    .map(({ path, basename }) => ({
      label: '@' + path,
      detail: '',
      file: { type: 'mention' as const, id: 'mention-' + path, path, displayName: basename },
      record: () => recordFrecencyUse(frecencyKey(cwd, path)),
    }))
}

export function chatCompletion(renderer: CliRenderer, input: TextareaRenderable, provider: AgentProvider, cwd: () => string, update: () => void) {
  const menu = new TextRenderable(renderer, { width: '100%', height: 0, wrapMode: 'none', flexShrink: 0 })
  const commands = local.concat(getSlashCommandSuggestions(provider).filter((c) => native[provider]?.includes(c.command.slice(1))))
  const attached = new Map<string, SendAttachment>()
  let choices: Choice[] = [],
    selected = 0,
    token = '',
    start = 0,
    message = ''
  let heading = '',
    subtitle = '',
    pageSize = 1
  let timer: ReturnType<typeof setTimeout> | undefined
  let generation = 0
  function paint(reserved = 0) {
    const theme = chatTheme(renderer)
    const room = Math.max(1, renderer.terminalHeight - 6 - reserved)
    const header = heading && room > 1 ? 1 : 0
    const height = Math.min(heading ? 9 : 4, room - header, message ? 1 : choices.length)
    menu.height = height + header
    pageSize = Math.max(1, height)
    const offset = heading ? Math.min(choices.length - height, Math.floor(selected / pageSize) * pageSize) : Math.max(0, selected - height + 1)
    const title = heading + ' · ' + (selected + 1) + '/' + choices.length + (subtitle ? ' · ' + subtitle : '')
    const columns = heading === 'Recent sessions' ? Math.min(54, Math.max(1, renderer.width - (renderer.width >= 48 ? 26 : 12))) : 0
    const parts = header ? [bold(fg(theme.amber)(fitText(title, renderer.width).trimEnd() + '\n'))] : []
    for (let i = offset; i < offset + height && !message; i++) {
      const item = choices[i]!
      const label = columns ? fitText(item.label, columns) : fitText(item.label, Math.max(1, renderer.width - 2)).trimEnd()
      const detail = fitText(item.detail, Math.max(0, renderer.width - textWidth(label) - 4)).trimEnd()
      if (i !== offset) parts.push(fg(theme.dim)('\n'))
      parts.push(i === selected ? bold(fg(theme.cyan)('› ' + label)) : fg(theme.text)('  ' + label))
      if (detail) parts.push(fg(theme.muted)('  ' + clean(detail).replace(/[\n\t]/g, ' ')))
    }
    menu.content = new StyledText(message ? [fg(theme.muted)(message)] : parts)
    return height + header
  }
  function close() {
    heading = ''
    subtitle = ''
    clearTimeout(timer)
    generation++
    choices = []
    message = ''
    selected = 0
  }
  function sync() {
    if (renderer.isDestroyed) return
    const text = input.plainText
    const cursor = input.getTextRange(0, input.cursorOffset).length
    const slash = cursor === text.length && /^\/[\w:-]*$/.test(text)
    const mention = slash ? null : detectMentionAtCursor(text, cursor)
    if (choices[0]?.choose && text) {
      close()
      update()
    }
    const next = slash ? text : mention ? '@' + mention.query : ''
    start = mention?.start ?? 0
    if (token === next) return
    token = next
    close()
    if (slash) {
      choices = filterSlashCommands(commands, text.slice(1)).map((c) => ({
        label: c.command,
        detail: [c.argumentHint, c.description].filter(Boolean).join(' '),
      }))
    } else if (mention) {
      const id = generation
      message = 'Finding files…'
      timer = setTimeout(async () => {
        try {
          const items = await files(cwd(), mention.query)
          if (id !== generation || renderer.isDestroyed) return
          choices = items
          message = items.length ? '' : 'No matching files'
        } catch {
          if (id !== generation || renderer.isDestroyed) return
          message = 'File search unavailable'
        }
        update()
      }, 55)
    }
    update()
  }
  input.onContentChange = sync
  input.onCursorChange = sync
  menu.once('destroyed', close)
  function pick(enter: boolean) {
    sync()
    const item = choices[selected]
    if (!item) return enter && message === 'Finding files…'
    if (item.choose) {
      close()
      input.clear()
      item.choose()
      return true
    }
    if (enter && !item.file && item.label === token) return false
    const text = input.plainText
    const before = text.slice(0, start)
    const after = text.slice(start + token.length)
    if (item.file) {
      attached.set(item.label, item.file)
      item.record?.()
    }
    const insertion = item.label + (item.file && !/^\s/.test(after) ? ' ' : '')
    const next = before + insertion + after
    close()
    token = ''
    input.replaceText(next)
    input.gotoBufferEnd()
    if (after) input.cursorOffset -= Array.from(after).length
    sync()
    close()
    update()
    return true
  }
  return {
    menu,
    paint,
    pick,
    showChoices(items: Choice[], index = 0, title = '', context = '') {
      close()
      token = ''
      choices = items
      heading = title
      subtitle = context
      selected = Math.max(0, index)
      update()
    },
    isOpen: () => !!(choices.length || message),
    showModels(models: SessionModelInfo[], current: string | null, choose: (value: string | undefined) => void) {
      close()
      token = ''
      choices = models.map((model) => ({
        label: clean(model.value),
        detail: clean((model.displayName === model.value ? model.description : model.displayName) ?? '').replace(/\s+/g, ' '),
        choose: () => choose(model.value),
      }))
      choices.push({ label: 'default', detail: 'Clear chat override', choose: () => choose(undefined) })
      selected = Math.max(
        0,
        models.findIndex((m) => m.value === current),
      )
      update()
    },
    paged: () => !!heading && choices.length > pageSize,
    handle(key: string) {
      if (heading && (key === 'pageup' || key === 'pagedown')) {
        selected = Math.min(choices.length - 1, Math.max(0, selected + (key === 'pageup' ? -pageSize : pageSize)))
        update()
        return true
      }
      if (!['up', 'down', 'tab', 'escape'].includes(key)) return false
      sync()
      if (!choices.length && !message) return false
      if (key === 'tab') return pick(false) || !!message
      if (key === 'escape') close()
      else if (choices.length) selected = (selected + choices.length + (key === 'up' ? -1 : 1)) % choices.length
      update()
      return true
    },
    attachments(text: string) {
      const result = activeMentionAttachments(text, [...attached.values()])
      return result.length ? result : undefined
    },
    reset() {
      attached.clear()
      close()
      token = ''
    },
  }
}
