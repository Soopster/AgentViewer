import { matchingPrompts } from './rawTranscript'
import type { SessionMessage } from '../../lib/types'

// The prompts `/rewind` can return to, newest first. Only what the user typed
// counts: tool results carry no text, and `!command` rows, local-command
// output and injected context all arrive as tagged user rows.
export type RewindCandidate = { uuid: string; text: string; timestamp?: string }

const INJECTED_USER_ROW = /^<(bash-input|bash-stdout|bash-stderr|local-command|command-name|command-message|task-notification|system-reminder)/

function promptText(content: unknown): string {
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  return content
    .flatMap((block) =>
      block && typeof block === 'object' && (block as { type?: unknown }).type === 'text' && typeof (block as { text?: unknown }).text === 'string'
        ? [(block as { text: string }).text]
        : [],
    )
    .join('\n\n')
    .trim()
}

function isMainChain(message: SessionMessage): boolean {
  return message.parent_tool_use_id == null
}

function promptCandidate(message: SessionMessage): RewindCandidate | undefined {
  if (message.type !== 'user' || !isMainChain(message)) return
  const text = promptText((message.message as { content?: unknown }).content)
  if (!text || INJECTED_USER_ROW.test(text)) return
  return { uuid: message.uuid, text, timestamp: message.timestamp }
}

// A checkpoint click needs one prompt. Check cheap row metadata before
// touching the body so unrelated cold pages stay closed.
export function rewindCandidate(raw: readonly SessionMessage[], uuid: string) {
  for (const message of matchingPrompts(raw, uuid)) {
    const candidate = promptCandidate(message)
    if (candidate) return candidate
  }
}

export function rewindCandidates(raw: readonly SessionMessage[]): RewindCandidate[] {
  const out: RewindCandidate[] = []
  for (let i = raw.length - 1; i >= 0; i--) {
    const candidate = promptCandidate(raw[i]!)
    if (candidate) out.push(candidate)
  }
  return out
}

// Claude and Pi fork inclusive of a message, so rewinding to before a prompt
// forks at the main-chain message preceding it. The id is the provider's own:
// Pi's rows carry its entry id as `providerMessageId`; Claude's uuid is native.
// null: the prompt opened the conversation, so returning before it is a fresh
// session; undefined: the prompt is not in this transcript.
export function forkPointBefore(raw: readonly SessionMessage[], uuid: string): string | null | undefined {
  const index = raw.findIndex((message) => message.uuid === uuid)
  if (index === -1) return undefined
  for (let i = index - 1; i >= 0; i -= 1) {
    const message = raw[i]!
    if (isMainChain(message)) return message.providerMessageId ?? message.uuid
  }
  return null
}
