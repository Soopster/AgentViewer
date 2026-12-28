import type { SessionMessage } from '../../../lib/types'

export type Transcript = { offset: number; total: number; messages: SessionMessage[] }
export type MessageWindow = { offset: number; total: number; messages: SessionMessage[]; replace?: boolean }

/** How many rows a new connection asks for again, so a changed last row is noticed. */
export const OVERLAP = 20

export function isWindow(value: unknown): value is MessageWindow {
  const window = value as Partial<MessageWindow> | null
  return typeof window === 'object' && window !== null && Array.isArray(window.messages) && typeof window.offset === 'number'
}

/**
 * Lays a window of messages over what is held. Null means they do not meet, or the transcript was
 * rewritten beneath them: positions are not stable names, so the caller has to read it afresh.
 */
export function mergeWindow(held: Transcript | null, window: MessageWindow, resuming = false): Transcript | null {
  const total = window.total ?? window.offset + window.messages.length
  if (!held || window.replace) return { offset: window.offset, total, messages: window.messages }
  const at = window.offset - held.offset
  if (at < 0 || at > held.messages.length) return null
  if (resuming && window.messages[0] && held.messages[at] && held.messages[at]!.uuid !== window.messages[0].uuid) return null
  const messages = [...held.messages.slice(0, at), ...window.messages]
  // A window cut short by its limit says nothing about the rows after it.
  const end = window.offset + window.messages.length
  if (end < total) messages.push(...held.messages.slice(at + window.messages.length))
  return { offset: held.offset, total, messages }
}

/** Puts an older page in front. Null when it does not meet what is held. */
export function prependPage(held: Transcript, page: MessageWindow): Transcript | null {
  if (page.offset + page.messages.length !== held.offset) return null
  return { offset: page.offset, total: held.total, messages: [...page.messages, ...held.messages] }
}
