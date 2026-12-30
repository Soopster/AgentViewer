// What a session's turns tell Beads: whether the context was compacted since the agent was
// briefed, and whether it ended a turn still holding work it has said nothing about.
import type { SessionMessage } from '../types'
import type { BeadBoard, Bead } from './model'

const textOf = (message: SessionMessage): string => {
  const content = (message.message as { content?: unknown } | undefined)?.content
  if (typeof content === 'string') return content
  return Array.isArray(content)
    ? content
        .map((block) =>
          block && typeof block === 'object' && (block as { type?: string }).type === 'text' ? String((block as { text?: string }).text ?? '') : '',
        )
        .join('\n')
    : ''
}

/** Each provider records a compaction differently; a miss only means no second briefing. */
function isCompaction(message: SessionMessage): boolean {
  if (message.type === 'system') return (message.message as { subtype?: string } | undefined)?.subtype === 'compact_boundary'
  if (message.uuid.endsWith('-compaction')) return true // Pi
  const text = textOf(message).trimStart()
  if (message.type === 'user') return text.startsWith('This session is being continued from a previous conversation') // Claude
  return /^Context compaction( completed\.)?$/.test(text.trim()) // Codex, OpenCode
}

export function compactedSince(messages: readonly SessionMessage[], since: number): boolean {
  return messages.some((message) => !!message.timestamp && Date.parse(message.timestamp) > since && isCompaction(message))
}

/** The turn was cut off, or ended by asking the person something: not the moment to push on. */
export function turnAwaitsPerson(messages: readonly SessionMessage[]): boolean {
  const last = [...messages].reverse().find((message) => message.type !== 'system' && textOf(message).trim())
  if (!last) return true
  const text = textOf(last).trim()
  return text.startsWith('[Request interrupted') || text.endsWith('?')
}

export type HeldClaim = { bead: Bead; claimedAt: number }

/** Issues this session's agent claimed and has since neither closed nor commented on. */
export function silentClaims(board: BeadBoard, sessionId: string): HeldClaim[] {
  return board.issues.flatMap((bead) => {
    // A person's own claim and a team's tasks are not this agent's to be chased about.
    if (bead.status !== 'in_progress' || !bead.assignee || bead.assignee === 'you' || bead.assignee.startsWith('team:')) return []
    if (!bead.sessions.some((item) => item.sessionId === sessionId)) return []
    const claimedAt = [...board.events].reverse().find((event) => event.id === bead.id && event.kind === 'claimed')?.at ?? bead.updatedAt
    return bead.comments.some((comment) => comment.at >= claimedAt) ? [] : [{ bead, claimedAt }]
  })
}

export function claimReminder(claims: readonly HeldClaim[], command: string): string {
  return [
    `You ended your turn still holding ${claims.length === 1 ? 'a Beads issue' : 'Beads issues'}:`,
    ...claims.slice(0, 5).map(({ bead }) => `- ${bead.id}: ${bead.title}`),
    'Bring the board up to date and then stop: close what is finished (say what you verified), comment on what you are still working on, or release what you will not finish. Do not start new work in this turn.',
    `Use the beads_close, beads_comment and beads_release tools if you have them, otherwise \`${command} close|comment|release <id>\`.`,
  ].join('\n')
}
