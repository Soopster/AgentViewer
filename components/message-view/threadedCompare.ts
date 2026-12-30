'use client'
import { extractTextContent } from '@/lib/composerStream'
import { sessionMessageWindowSignature } from '../../lib/sessionMessageWindow'
import { compactStableFingerprint } from '../../lib/compactFingerprint'
import type { ThreadedMessage } from '../../lib/threading'
import type { Session, SessionMessage } from '../../lib/types'
import type { PendingMessageBaseline } from './types'

export function withProviderQuery(path: string, provider?: Session['provider'], providerInstanceId?: Session['providerInstanceId']): string {
  if (!provider && !providerInstanceId) return path
  const params = new URLSearchParams()
  if (provider) params.set('provider', provider)
  if (providerInstanceId) params.set('providerInstanceId', providerInstanceId)
  const separator = path.includes('?') ? '&' : '?'
  return `${path}${separator}${params.toString()}`
}
function sameValue(a: unknown, b: unknown): boolean {
  return a === b || (!!a && !!b && compactStableFingerprint(a) === compactStableFingerprint(b))
}
function usageEqual(a: ThreadedMessage['usage'], b: ThreadedMessage['usage']): boolean {
  return (
    a?.input_tokens === b?.input_tokens &&
    a?.output_tokens === b?.output_tokens &&
    a?.cache_read_input_tokens === b?.cache_read_input_tokens &&
    a?.cache_creation_input_tokens === b?.cache_creation_input_tokens
  )
}
function threadedBlockEqual(a: ThreadedMessage['blocks'][number], b: ThreadedMessage['blocks'][number]): boolean {
  if (a.type !== b.type) return false

  switch (a.type) {
    case 'text':
      return b.type === 'text' && a.text === b.text && sameValue(a.subagentActivity, b.subagentActivity)
    case 'thinking':
      return (
        a.thinking === (b.type === 'thinking' ? b.thinking : '') &&
        a.signature === (b.type === 'thinking' ? b.signature : undefined) &&
        a.reasoningText === (b.type === 'thinking' ? b.reasoningText : undefined) &&
        sameValue(a.reasoning, b.type === 'thinking' ? b.reasoning : undefined)
      )
    case 'image':
      return a === b
    case 'system_reminder':
      return a.content === (b.type === 'system_reminder' ? b.content : '')
    case 'slash_command':
      return (
        a.command === (b.type === 'slash_command' ? b.command : '') &&
        a.message === (b.type === 'slash_command' ? b.message : '') &&
        a.args === (b.type === 'slash_command' ? b.args : '')
      )
    case 'local_command_stdout':
      return a.stdout === (b.type === 'local_command_stdout' ? b.stdout : '')
    case 'bash_input':
      return a.command === (b.type === 'bash_input' ? b.command : '')
    case 'bash_output':
      return b.type === 'bash_output' && a.stdout === b.stdout && a.stderr === b.stderr
    case 'plugin_block':
      return b.type === 'plugin_block' && a.kind === b.kind && a.text === b.text && compactStableFingerprint(a.card) === compactStableFingerprint(b.card)
    case 'coordinator_brief':
      return b.type === 'coordinator_brief' && a.text === b.text
    case 'coordinator_mail':
      return (
        b.type === 'coordinator_mail' &&
        a.deliveryId === b.deliveryId &&
        a.messages.length === b.messages.length &&
        a.messages.every((message, index) => message.id === b.messages[index]?.id && message.body === b.messages[index]?.body)
      )
    case 'task_notification':
      return (
        b.type === 'task_notification' &&
        a.taskId === b.taskId &&
        a.toolUseId === b.toolUseId &&
        a.outputFile === b.outputFile &&
        a.status === b.status &&
        a.summary === b.summary &&
        a.result === b.result &&
        a.usage.totalTokens === b.usage.totalTokens &&
        a.usage.toolUses === b.usage.toolUses &&
        a.usage.durationMs === b.usage.durationMs
      )
    case 'claude_system':
      return b.type === 'claude_system' && a.subtype === b.subtype && a.payload === b.payload
    case 'tool_thread':
      return b.type === 'tool_thread' && a.toolUse === b.toolUse && a.result === b.result
  }
}
export function threadedMessageEqual(a: ThreadedMessage, b: ThreadedMessage): boolean {
  if (a === b) return true
  if (
    a.uuid !== b.uuid ||
    a.role !== b.role ||
    a.sessionId !== b.sessionId ||
    a.timestamp !== b.timestamp ||
    a.provider !== b.provider ||
    a.origin?.kind !== b.origin?.kind ||
    !usageEqual(a.usage, b.usage) ||
    a.aborted !== b.aborted ||
    a.resumeReason !== b.resumeReason ||
    a.taskDescription !== b.taskDescription ||
    !sameValue(a.subagentRetry, b.subagentRetry) ||
    a.blocks.length !== b.blocks.length
  ) {
    return false
  }

  for (let index = 0; index < a.blocks.length; index += 1) {
    if (!threadedBlockEqual(a.blocks[index], b.blocks[index])) return false
  }
  return true
}
export function threadedMessageKey(message: ThreadedMessage): string {
  return `${message.provider ?? 'claude'}:${message.uuid}`
}
function sessionMessageThreadedKey(message: SessionMessage): string {
  return `${message.provider ?? 'claude'}:${message.uuid}`
}
export function sessionMessageFingerprint(message: SessionMessage | undefined): string | null {
  return message ? message.uuid + '|' + sessionMessageWindowSignature(message) : null
}
export function isDurableSessionMessage(message: SessionMessage): boolean {
  return message.ephemeral !== true
}
export function buildPendingMessageBaseline(messages: SessionMessage[], sessionId: string): PendingMessageBaseline {
  const durableMessages = messages.filter(isDurableSessionMessage)
  // The reader retains immutable objects for unchanged rows. Keep those
  // references for the pending turn and only hash replacements on demand.
  const messagesByKey = new Map<string, SessionMessage>()
  for (const message of durableMessages) messagesByKey.set(sessionMessageThreadedKey(message), message)
  return {
    count: durableMessages.length,
    lastUuid: durableMessages.at(-1)?.uuid ?? null,
    lastFingerprint: sessionMessageFingerprint(durableMessages.at(-1)),
    sessionId,
    messagesByKey,
  }
}
/**
 * The baseline of a turn joined while it runs: everything saved before it, and its prompt once that is
 * saved. Its other saved rows are drawn live, so they are left out until the turn is over.
 */
export function buildJoinedTurnBaseline(messages: SessionMessage[], sessionId: string, turn: { startedAt: number; message: string }): PendingMessageBaseline {
  const durable = messages.filter(isDurableSessionMessage)
  const asked = turn.message.trim()
  const time = (message: SessionMessage) => (message.timestamp ? Date.parse(message.timestamp) : NaN)
  // Some providers record whole seconds.
  const since = Math.floor(turn.startedAt / 1000) * 1000
  const isPrompt = (message: SessionMessage) => message.type === 'user' && asked !== '' && extractTextContent(message.message.content).includes(asked)
  let prompt = durable.findIndex((message) => isPrompt(message) && time(message) >= since)
  if (prompt < 0) prompt = durable.findLastIndex((message) => isPrompt(message) && Number.isNaN(time(message)))
  const firstOfTurn = durable.findIndex((message) => time(message) >= turn.startedAt)
  // Codex sends the prompt back as the turn's first live row, which is the one to show.
  const promptSaved = prompt >= 0 && durable[prompt]!.provider !== 'codex'
  const end = promptSaved ? prompt + 1 : prompt >= 0 ? prompt : firstOfTurn >= 0 ? firstOfTurn : durable.length
  return { ...buildPendingMessageBaseline(durable.slice(0, end), sessionId), joined: { ...turn, promptSaved } }
}
export function retargetPendingMessageBaseline(baseline: PendingMessageBaseline, sessionId: string, resetKnownMessages = false): PendingMessageBaseline {
  if (resetKnownMessages) {
    return {
      count: 0,
      lastUuid: null,
      lastFingerprint: null,
      sessionId,
      messagesByKey: new Map(),
    }
  }
  return { ...baseline, sessionId }
}
export function messagesChangedSinceBaseline(messages: SessionMessage[], baseline: PendingMessageBaseline): SessionMessage[] {
  return messages.filter((message) => {
    const key = sessionMessageThreadedKey(message)
    const previous = baseline.messagesByKey.get(key)
    return !previous || (previous !== message && sessionMessageWindowSignature(previous) !== sessionMessageWindowSignature(message))
  })
}
