import type { GitData } from '../gitProvider'
import type { Session } from '../types'

/** What a handoff brief reads beyond the transcript: the checkout's state and the session's bookmarks. */
export type PluginHandoffService = {
  readonly switchProvider: (request: SwitchRequest, signal?: AbortSignal) => Promise<SwitchResult>
  readonly readGit: (cwd: string, signal?: AbortSignal) => Promise<GitData>
  readonly bookmarkIds: (session: Session, signal?: AbortSignal) => Promise<readonly string[]>
}

export type SwitchPreview = {
  cwd: string
  title: string
  conversationId?: string
  revision: string
  providers: { id: string; label: string; provider: string }[]
  chain: string[]
  context: string
  latest?: Session
}
export type SwitchRequest = {
  source: import('./bookmarks').PluginSessionRef
  destination?: string
  revision?: string
}
export type SwitchResult = SwitchPreview & { opened?: Session }
