'use client'
// The agents a session has at work, as the shown view asks: listed under the composer
// (`agentList: 'list'`) and counted after the turn has ended (`agentWaiting`).
import { useEffect, useState } from 'react'
import { SUBAGENT_GLYPHS, subagentsOfSession, waitingForAgentsParts, type LiveSubagent } from '@/lib/subagentActivity'
import type { Session, SessionMessage } from '@/lib/types'
import { sharedJson, startPoll } from '@/lib/web/poll'
import { subscribeSessionsRunning } from '@/lib/web/sessionsRunning'
import { modAppStore } from '@/lib/plugins/modApp'
import { useDisabledPlugins } from '@/lib/plugins/useDisabledPlugins'
import { useWebViewStyle } from './webViewStyle'

const SHOWN = 6
const NONE: LiveSubagent[] = []

type AtWork = { agents: LiveSubagent[]; external: boolean }
const NOBODY: AtWork = { agents: NONE, external: false }

function useSubagentsAtWork(session: Session | null | undefined, enabled: boolean): AtWork {
  const [live, setLive] = useState(NONE)
  const [external, setExternal] = useState(NONE)
  const { sessionId, provider, providerInstanceId } = session ?? {}
  const same = (next: LiveSubagent[]) => (previous: LiveSubagent[]) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
  useEffect(() => {
    if (!enabled || !sessionId) return
    const stop = subscribeSessionsRunning((activity) => {
      setLive(same(subagentsOfSession(activity.subagents, { sessionId, provider, providerInstanceId })))
    })
    return () => {
      stop()
      setLive(NONE)
    }
  }, [enabled, sessionId, provider, providerInstanceId])
  // A chat another program runs reports nothing here, so its agents are read off what they have saved.
  useEffect(() => {
    if (!enabled || !sessionId || (provider ?? 'claude') !== 'claude') return
    const query = new URLSearchParams({ working: '1', provider: 'claude', ...(providerInstanceId ? { providerInstanceId } : {}) })
    let current = true
    const stop = startPoll(
      async () => {
        const response = await sharedJson(`/api/sessions/${encodeURIComponent(sessionId)}/subagents?${query}`)
        const working = response.ok ? ((response.body as { working?: LiveSubagent[] } | null)?.working ?? NONE) : NONE
        if (current) setExternal(same(working))
        return working.length > 0
      },
      4000,
      { maxMs: 15_000 },
    )
    return () => {
      current = false
      stop()
      setExternal(NONE)
    }
  }, [enabled, sessionId, provider, providerInstanceId])
  return live.length ? { agents: live, external: false } : external.length ? { agents: external, external: true } : NOBODY
}

export function SubagentRoster({ session }: { session: Session | null | undefined }) {
  const style = useWebViewStyle()
  const { agents } = useSubagentsAtWork(session, style.agentList === 'list')
  const canOpen = !useDisabledPlugins().has('subagents')
  if (!agents.length) return null
  const marks = SUBAGENT_GLYPHS[style.subagentGlyphs ?? 'default']
  return (
    <div className="brumby-subagent-roster" data-testid="subagent-roster" aria-label="Agents at work">
      <div className="brumby-subagent-roster-main">
        <span aria-hidden>{marks.main}</span>
        <span>main</span>
      </div>
      {agents.slice(0, SHOWN).map((agent) => (
        <button key={agent.id} type="button" disabled={!canOpen} title={agent.activity} onClick={() => modAppStore.host()?.runCommand('subagents')}>
          <span aria-hidden>{marks.running}</span>
          <span>{agent.type}</span>
          <span className="brumby-subagent-roster-activity">{agent.activity}</span>
        </button>
      ))}
      {agents.length > SHOWN ? (
        <div>
          <span />
          <span>+{agents.length - SHOWN} more</span>
        </div>
      ) : null}
    </div>
  )
}

/** Whether the chat's own turn is over, for one this app does not run: its transcript ends in a reply. */
function endsInReply(messages: readonly SessionMessage[]): boolean {
  const last = messages.findLast(
    (message) => (message.type === 'user' || message.type === 'assistant') && !message.parent_tool_use_id && !message.origin?.kind?.startsWith('subagent:'),
  )
  if (last?.type !== 'assistant') return false
  const content = (last.message as { content?: unknown }).content
  return typeof content === 'string' || (Array.isArray(content) && (content.at(-1) as { type?: string } | undefined)?.type === 'text')
}

export function WaitingForAgents({ session, messages }: { session: Session | null | undefined; messages: readonly SessionMessage[] }) {
  const { agents, external } = useSubagentsAtWork(session, useWebViewStyle().agentWaiting === true)
  const count = agents.length
  if (!count || (external && !endsInReply(messages))) return null
  const [before, number, after] = waitingForAgentsParts(count)
  return (
    <div className="brumby-waiting-for-agents" role="status">
      <span aria-hidden>✻ </span>
      {before}
      <strong>{number}</strong>
      {after}
    </div>
  )
}
