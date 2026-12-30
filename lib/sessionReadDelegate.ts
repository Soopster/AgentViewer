// Lets one isolate answer another's transcript reads.
//
// The TUI is two JS VMs. Its worker reads, maps and caches every transcript shown; code on
// the render thread that calls lib/sessionReads.ts (plan review, turn hooks, recaps, goals)
// would otherwise read and parse the same transcript again there, index it again, and for
// Codex and OpenCode start a second provider server to do it. The TUI installs a delegate at
// boot (tui/opentui/workerSessionReads.ts); the web daemon has one VM and installs none.
import type { MessageListParams, SessionMessageWindow } from './adapters/types'
import type { AgentProvider, SessionInfo } from './types'

export type SessionReadDelegate = {
  readMessageWindow(sessionId: string, params: MessageListParams, provider: AgentProvider, providerInstanceId?: string): Promise<SessionMessageWindow>
  readInfo(sessionId: string, provider: AgentProvider, providerInstanceId?: string): Promise<SessionInfo | null>
}

/** Whole-archive scans stay where they were asked: one would hold the serial worker against the open the user is waiting on. */
export const DELEGATED_WINDOW_MAX = 2_000

let delegate: SessionReadDelegate | null = null

export function installSessionReadDelegate(next: SessionReadDelegate | null): void {
  delegate = next
}

/**
 * Claude's transcript is a file both isolates see alike. The other providers keep live turns in
 * the isolate that runs them, so once this one has loaded a provider's runtime its own read is
 * the newer one. Until then nothing here can know more than the store does.
 */
export function delegateForMessages(provider: AgentProvider, params: MessageListParams, runtimeLoaded: boolean): SessionReadDelegate | null {
  if (!delegate || params.limit > DELEGATED_WINDOW_MAX) return null
  return provider === 'claude' || !runtimeLoaded ? delegate : null
}

/**
 * Reading it here would load the provider's adapter, and with it its SDK (Claude's is ~13MB), into
 * an isolate that may never run a turn. Once the runtime is loaded both are here already.
 */
export function delegateForInfo(runtimeLoaded: boolean): SessionReadDelegate | null {
  return runtimeLoaded ? null : delegate
}
