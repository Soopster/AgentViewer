import { type CliRenderer } from '@opentui/core'
import { sessionActivityMs } from './app/sessionList'
import type { Session, AgentProvider } from '../../lib/types'
import { chatTheme, print, promptText } from './nativeChatTranscript'
import { fitText } from './textLayout'

export type ChatReads = Pick<
  typeof import('../../lib/tui/service'),
  'readTuiSessions' | 'readTuiSessionDetail' | 'readTuiSessionBookmarkIds' | 'readTuiSessionDiagnostics'
>

export async function recentChatSessions(service: ChatReads, target: { provider: AgentProvider; providerInstanceId?: string }) {
  const rows = await service.readTuiSessions(target.provider, target.providerInstanceId)
  return rows
    .filter(
      (row) =>
        (!row.provider || row.provider === target.provider) &&
        (!target.providerInstanceId || (row.providerInstanceId ?? target.provider) === target.providerInstanceId),
    )
    .sort((a, b) => sessionActivityMs(b) - sessionActivityMs(a))
}

export function sessionCommands(renderer: CliRenderer, service: ChatReads, target: { provider: AgentProvider; providerInstanceId?: string }) {
  let recent: Session[] = []
  return async (command: string, arg: string, session: Session | undefined) => {
    const theme = chatTheme(renderer)
    const note = (message: string) => print(renderer, message, theme.muted)
    if (command === '/recent') {
      recent = []
      recent = (await recentChatSessions(service, target)).slice(0, 10)
      if (!recent.length) return note('No recent sessions for ' + target.provider)
      note('Recent · ' + target.provider + ' · /resume <number>')
      for (const [index, row] of recent.entries()) {
        const label = row.customTitle || row.summary || row.firstPrompt || row.sessionId
        note(fitText(index + 1 + ' · ' + promptText(label).replace(/\s+/g, ' '), renderer.width).trimEnd())
      }
      return
    }
    if (command === '/resume') {
      if (!arg) return note('Use /recent then /resume <number>, or /resume <session ID>')
      const candidate =
        /^\d+$/.test(arg) && recent.length
          ? recent[Number(arg) - 1]
          : { provider: target.provider, providerInstanceId: target.providerInstanceId, sessionId: arg }
      if (!candidate) return note('Choose a number from /recent')
      const detail = await service.readTuiSessionDetail(candidate)
      if (!detail.info && !detail.threadedMessages.length) throw Error('Session not found')
      const next = { ...candidate, provider: target.provider, cwd: detail.info?.cwd ?? candidate.cwd }
      print(renderer, ['Resumed', next.sessionId, next.cwd].filter(Boolean).join(' · '), theme.green)
      return { session: next, rows: detail.threadedMessages.slice(-20) }
    }
    if (!session || session.isPending) return note('Send a prompt or use /resume first')
    if (command === '/diagnostics') {
      const { currentModel, sections } = await service.readTuiSessionDiagnostics(session)
      note('Model · ' + (currentModel || 'unknown'))
      for (const section of sections) {
        print(renderer, section.title, theme.cyan)
        note(section.items.slice(0, 12).join('\n'))
      }
      return
    }
    if (command === '/find' && !arg) return note('Use /find <text> to search saved messages')
    const bookmarks = command === '/bookmarks' ? new Set(await service.readTuiSessionBookmarkIds(session)) : null
    if (bookmarks && !bookmarks.size) return note('No bookmarks in this session')
    const { threadedMessages } = await service.readTuiSessionDetail(session)
    const query = arg.toLowerCase()
    let count = 0
    for (let i = threadedMessages.length - 1; i >= 0 && count < 10; i--) {
      const row = threadedMessages[i]!
      if (bookmarks && !bookmarks.has(row.uuid)) continue
      const raw = row.blocks.map((block) => (block.type === 'text' ? block.text : block.type === 'tool_thread' ? block.toolUse.name : '')).join(' ')
      const text = (row.role === 'user' ? promptText(raw) : raw).replace(/\s+/g, ' ').trim()
      const index = bookmarks ? 0 : text.toLowerCase().indexOf(query)
      if (index < 0) continue
      const start = Math.max(0, index - 24)
      const snippet = fitText((start ? '…' : '') + text.slice(start), Math.max(10, renderer.width - 12)).trimEnd()
      print(renderer, row.role + ' › ' + (snippet || '[' + row.blocks[0]?.type + ']'), row.role === 'user' ? theme.green : theme.cyan)
      count++
    }
    if (!count) note('No matches in recent saved messages')
  }
}
