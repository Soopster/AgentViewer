import { useCallback, useEffect, useRef } from 'react'
import type { AgentProvider } from '../../lib/types'
import { useDistinctState } from './useDistinctState'

/**
 * Whether a session's provider runtime may be warmed ahead of its next turn.
 *
 * One rule for every provider: only once the person has engaged that session's
 * composer (`useComposerEngagement`). Warming is the first thing that loads the
 * send path, and it starts processes: a Claude CLI with each configured MCP
 * server (measured 650MB), an `opencode serve`, Pi's SDK. An open composer is
 * not engagement, because "open" is saved and restored with the workspace and
 * stays true while tabs are switched. Resuming Claude also rewrites its
 * transcript. A new session is warmed by the action that creates it.
 */
export function shouldPrewarmTuiRuntime(
  provider: AgentProvider | undefined,
  isPending: boolean,
  engaged: boolean,
): boolean {
  if (!engaged) return false
  const resolvedProvider = provider ?? 'claude'
  // Codex resume advances its activity timestamp. Even typing must leave the
  // session alone; the actual send resumes it when needed.
  if (resolvedProvider === 'codex') return false
  // A pending OpenCode or Copilot session has no identity to resume yet.
  return !isPending || (resolvedProvider !== 'opencode' && resolvedProvider !== 'copilot')
}

/** Providers whose commands and options are read through the runtime a prewarm starts. */
export function composerAffordancesNeedRuntime(provider: AgentProvider | undefined): boolean {
  return provider !== 'codex' && provider !== 'opencode'
}

/**
 * The session whose composer the person is using: they opened the composer on
 * it, or typed into it. Switching to another session, or restoring a workspace
 * that was left with its composer open, is not use.
 */
export function useComposerEngagement(composerActive: boolean, sessionKey: string | null) {
  const [engagedKey, setEngagedKey] = useDistinctState<string | null>(null)
  const sessionKeyRef = useRef(sessionKey)
  useEffect(() => { sessionKeyRef.current = sessionKey }, [sessionKey])
  const wasActive = useRef(composerActive)
  useEffect(() => {
    if (composerActive && !wasActive.current) setEngagedKey(sessionKeyRef.current)
    wasActive.current = composerActive
  }, [composerActive, setEngagedKey])
  const engageComposer = useCallback(() => setEngagedKey(sessionKeyRef.current), [setEngagedKey])
  return { composerEngaged: engagedKey !== null && engagedKey === sessionKey, engageComposer }
}
