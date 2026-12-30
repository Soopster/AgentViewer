import type { ThreadedMessage } from './threading'
import { hasLiveTurnRows } from './liveTurnProviders'
import { sessionIdentityKey, type SessionIdentity } from './sessionIdentity'

// Asked for every live message at every update; messages are replaced, never edited.
const owners = new WeakMap<ThreadedMessage, string | null>()
export function messageOwner(message: ThreadedMessage): string | null {
  let owner = owners.get(message)
  if (owner === undefined) {
    const { provider, providerInstanceId, sessionId } = message
    owners.set(message, (owner = sessionId ? sessionIdentityKey({ provider, providerInstanceId, sessionId }) : null))
  }
  return owner
}
export function userMessageText(message: ThreadedMessage): string {
  return message.blocks
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('\n')
    .trim()
}
export function sameUserMessage(a: ThreadedMessage, b: ThreadedMessage): boolean {
  return a.role === 'user' && b.role === 'user' && messageOwner(a) === messageOwner(b) && userMessageText(a) !== '' && userMessageText(a) === userMessageText(b)
}
// Codex preserves the client-supplied prompt ID separately from its native item ID.
export function codexPromptId(message: ThreadedMessage): string | undefined {
  return message.provider === 'codex' && message.role === 'user' ? message.requestId : undefined
}
/** Replace a pending echo when its provider acknowledgement arrives. Never deduplicate two durable prompts by text. */
export function upsertComposerMessage(messages: ThreadedMessage[], next: ThreadedMessage): ThreadedMessage[] {
  const owner = messageOwner(next)
  const promptId = codexPromptId(next)
  const index = messages.findIndex(
    (message) =>
      (message.uuid === next.uuid || (promptId && message.uuid === promptId) || codexPromptId(message) === next.uuid) && messageOwner(message) === owner,
  )
  // A native row can arrive before the steering request returns its receipt.
  if (index >= 0 && codexPromptId(messages[index]) === next.uuid) return messages
  if (index >= 0) return messages.map((message, at) => (at === index ? next : message))
  const echo = next.uuid !== 'live-user' ? messages.findIndex((message) => message.uuid === 'live-user' && sameUserMessage(message, next)) : -1
  if (echo >= 0) return messages.map((message, at) => (at === echo ? next : message))
  return [...messages, next]
}

/** Bind an optimistic row to its SDK message ID before persisted content lands.
 * Provider-added context can change the prompt text, so receipts use identity. */
export function acknowledgeComposerMessage(
  messages: ThreadedMessage[],
  owner: SessionIdentity,
  messageUuid: string,
  echoUuid = 'live-user',
): ThreadedMessage[] {
  const key = sessionIdentityKey(owner)
  const echo = messages.findIndex((message) => message.role === 'user' && message.uuid === echoUuid && messageOwner(message) === key)
  if (echo < 0 || echoUuid === messageUuid) return messages
  if (messages.some((message) => (message.uuid === messageUuid || codexPromptId(message) === messageUuid) && messageOwner(message) === key)) {
    return messages.filter((_, index) => index !== echo)
  }
  return messages.map((message, index) => (index === echo ? { ...message, uuid: messageUuid } : message))
}
/** Persisted rows replace their live counterparts synchronously in the render snapshot. */
export function indexComposerMessages(persisted: readonly ThreadedMessage[], recentUserIds: ReadonlySet<string> = new Set()) {
  const ids = new Set<string>()
  const recentUsers: ThreadedMessage[] = []
  const reasoning = new Map<string, ThreadedMessage>()
  for (const message of persisted) {
    const owner = messageOwner(message)
    const key = `${owner}\u0000${message.uuid}`
    ids.add(key)
    const promptId = codexPromptId(message)
    if (promptId) ids.add(`${owner}\u0000${promptId}`)
    if (message.role === 'user' && recentUserIds.has(message.uuid)) recentUsers.push(message)
    if (message.blocks.some((block) => block.type === 'thinking' && block.reasoning)) reasoning.set(key, message)
  }
  return { ids, recentUsers, reasoning }
}
export type ComposerHistory =
  | ReturnType<typeof indexComposerMessages>
  | {
      lookup(key: string, uuid: string): { found: boolean; reasoning?: ThreadedMessage }
      recentUsers: ThreadedMessage[]
    }
export function visibleComposerMessages(live: ThreadedMessage[], index: ComposerHistory): ThreadedMessage[] {
  // Each echo stands for one saved prompt, so sending the same words twice shows them twice.
  const recentUsers = [...index.recentUsers]
  return live.filter((message) => {
    if (message.role === 'assistant' && hasLiveTurnRows(message.provider)) return true
    // Keep the stream's tool state until the turn settles. A polled item can
    // precede its result/output; dropping the live row loses subsequent deltas.
    if ((message.provider === 'codex' || message.provider === 'claude') && message.blocks.some((block) => block.type === 'tool_thread')) return true
    const key = `${messageOwner(message)}\u0000${message.uuid}`
    const hit = 'lookup' in index ? index.lookup(key, message.uuid) : { found: index.ids.has(key), reasoning: index.reasoning.get(key) }
    const saved = hit.reasoning
    if (
      saved &&
      message.blocks.some((block) => block.type === 'thinking' && block.reasoning) &&
      JSON.stringify(saved.blocks) !== JSON.stringify(message.blocks)
    )
      return true
    if (hit.found) return false
    const echoOf = message.uuid.startsWith('live-user') ? recentUsers.findIndex((saved) => sameUserMessage(message, saved)) : -1
    if (echoOf >= 0) recentUsers.splice(echoOf, 1)
    return echoOf < 0
  })
}
/**
 * Whether the last reply shown live is in the saved transcript. A provider can save a turn's first rows
 * well before its last, and dropping the live rows then took the reply off the screen until the next
 * read. A row still under a temporary id cannot be looked up, and does not hold anything up.
 */
export function liveReplySaved(live: ThreadedMessage[], index: ComposerHistory): boolean {
  const last = live.findLast((message) => message.role === 'assistant')
  if (!last || last.uuid.startsWith('live-') || last.uuid.includes('-live-')) return true
  const key = `${messageOwner(last)}\u0000${last.uuid}`
  return 'lookup' in index ? index.lookup(key, last.uuid).found : index.ids.has(key)
}
/**
 * The live rows to hold on to once a read has caught up. Claude's saved rows are only hidden: they say
 * where the others belong, and a compaction can take them out of the saved transcript again. An echo
 * still under its temporary id can never match its saved row, so that one goes.
 */
export function heldComposerMessages(live: ThreadedMessage[], index: ComposerHistory): ThreadedMessage[] {
  const visible = new Set(visibleComposerMessages(live, index))
  return live.filter((message) => visible.has(message) || (message.provider === 'claude' && !message.uuid.startsWith('live-')))
}
