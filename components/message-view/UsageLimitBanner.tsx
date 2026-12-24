'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { Gauge } from 'lucide-react'
import type { Session, SessionMessage } from '@/lib/types'
import type { PluginSchedulesService } from '@/lib/plugins/schedules'
import type { LiveTurnStatus } from '@/lib/liveTurnStatus'
import { usageLimitResetsAt } from '@/lib/liveTurnStatus'
import { usePlanLimits } from './useStripReadings'
import { sessionSelectionKey } from '../session-catalog/selectionKey'
import { recordSessionLimit, subscribeSessionLimits, limitVersion } from '../session-list/sessionLimits'

type Props = {
  session: Session
  messages: SessionMessage[]
  liveStatus?: LiveTurnStatus
  busy: boolean
  error?: string | null
  schedules?: PluginSchedulesService
}

// Look only at the last reply. A mention in a prompt or earlier turn is history.
function lastLimit(messages: SessionMessage[], session: Session, error?: string | null) {
  const reached = /^(?:you['’]ve hit your (?:[\w-]+ )?limit\b|usage limit reached\b|you have reached your usage limit\b)/i
  if (error && reached.test(error.trim())) return { id: error }
  for (let i = messages.length - 1; i >= 0; i--) {
    const row = messages[i]
    if (row.session_id !== session.sessionId || (row.provider && row.provider !== session.provider)) continue
    if (row.type === 'system') {
      const at = usageLimitResetsAt(row.message as Record<string, unknown>)
      if (at) return { id: row.uuid, reset: at * 1000 }
      continue
    }
    if (row.type !== 'assistant') break
    const content = row.message.content
    const text = typeof content === 'string' ? content : content?.find((block): block is import('@/lib/types').TextBlock => block.type === 'text')?.text
    if (text && reached.test(text.trim())) return { id: row.uuid }
    break
  }
  return null
}

export function UsageLimitBanner({ session, messages, liveStatus, busy, error, schedules }: Props) {
  const automatic = liveStatus?.startsWith('usage-limit:') ? Number(liveStatus.split(':')[1]) * 1000 : 0
  const stopped = !busy && !automatic ? lastLimit(messages, session, error) : null
  const limits = usePlanLimits(session, Boolean(stopped && !stopped.reset))
  const reset = automatic || stopped?.reset || Math.max(0, ...(limits?.windows ?? [])
    .filter(window => window.utilization >= 99).map(window => window.resetsAt ?? 0))
  useSyncExternalStore(subscribeSessionLimits, limitVersion, () => 0)
  const [snoozed, setSnoozed] = useState(0)
  const key = sessionSelectionKey(session)
  const active = Boolean(automatic || stopped) && (!reset || reset > Date.now())
  useEffect(() => {
    if (!active) {
      if (messages.length || busy || reset) recordSessionLimit(key, null)
      return
    }
    recordSessionLimit(key, reset || undefined)
    if (!reset) return () => recordSessionLimit(key, null)
  }, [active, key, reset, messages.length, busy])
  if (!active || (reset && (snoozed === reset || (session.inbox?.snoozedUntil ?? 0) >= reset))) return null
  return <div className="av-usage-banner" role="status">
    <Gauge size={14} /><strong>Usage limit reached</strong>
    {reset > 0 && <time dateTime={new Date(reset).toISOString()}>
      {automatic ? 'Resumes' : 'Resets'} {new Date(reset).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
    </time>}
    {reset > 0 && <LimitActions key={reset} session={session} reset={reset}
      schedules={automatic ? undefined : schedules} onSnooze={() => setSnoozed(reset)} />}
  </div>
}

function LimitActions({ session, reset, schedules, onSnooze }: Pick<Props, 'session' | 'schedules'> & { reset: number; onSnooze: () => void }) {
  const [pending, setPending] = useState(false)
  const [scheduled, setScheduled] = useState(false)
  const [failure, setFailure] = useState('')
  const { sessionId, provider, providerInstanceId } = session
  const act = async (resume: boolean) => {
    setPending(true)
    setFailure('')
    try {
      if (resume && schedules && provider) {
        const existing = await schedules.list()
        const prompt = 'Continue the task interrupted by the usage limit.'
        if (!existing.some(item => item.enabled && item.trigger.kind === 'at' && item.trigger.at === reset &&
          item.action.kind === 'prompt-session' && item.action.provider === provider && item.action.instance === providerInstanceId &&
          item.action.sessionId === sessionId && item.prompt === prompt)) {
          await schedules.create({
            name: 'Resume after usage limit', prompt, trigger: { kind: 'at', at: reset },
            action: { kind: 'prompt-session', sessionId, provider, instance: providerInstanceId },
            overlap: 'skip', expiresAt: reset + 15 * 60_000,
          })
        }
        setScheduled(true)
      } else if (!resume) {
        const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/inbox`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'snooze', provider, providerInstanceId, snoozedUntil: reset }),
        })
        if (!response.ok) throw new Error('Unable to snooze session')
        onSnooze()
      }
    } catch (err) { setFailure(err instanceof Error ? err.message : 'Action failed') }
    finally { setPending(false) }
  }
  return <>
    <div>
      {scheduled ? <span>Resume scheduled</span> : schedules && provider && <button disabled={pending} type="button"
        title="Schedule one continuation in this session. Manage it in Schedules." onClick={() => void act(true)}>Resume at reset</button>}
      <button type="button" disabled={pending} onClick={() => void act(false)}>Snooze until reset</button>
    </div>
    {failure && <span role="alert">{failure}</span>}
  </>
}
