// Multiplayer sessions as a plugin service: this client's identity, who is
// present, and a session's comments. Browser-safe types only.
import type { Presence, PresenceKind, SessionComment } from '../multiplayer/model'

export type PluginMultiplayerService = {
  /** This window or process, as others see it. */
  readonly self: () => { clientId: string; name: string; kind: PresenceKind }
  readonly setName: (name: string) => void
  readonly heartbeat: (sessionKey: string | null, leaving?: boolean) => Promise<Presence[]>
  /** Read the session thread together with its presence heartbeat when supported. */
  readonly observe?: (sessionKey: string | null) => Promise<{ presence: Presence[]; comments: SessionComment[] }>
  readonly presence: (signal?: AbortSignal) => Promise<Presence[]>
  readonly comments: (sessionKey: string, signal?: AbortSignal) => Promise<SessionComment[]>
  readonly comment: (sessionKey: string, text: string, messageUuid?: string | null) => Promise<SessionComment>
}
