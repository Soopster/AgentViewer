// What the readings say, kept apart from where they are drawn so a smoke can read it.
import type { ModAppSnapshot } from '../../lib/plugins/modApp'
import type { BarItemReading, ReadingPopoverRow } from '../../lib/plugins/barItems'
import { formatCountdown, nextRunLine, nextScheduledRun } from '../../lib/schedules/describe'
import type { ScheduleListing } from '../../lib/schedules/service'

const SESSION_ROW_LIMIT = 12

/** Sessions needing an answer lead; running ones follow. Nothing to say reads as null. */
export function activityReading(snapshot: Pick<ModAppSnapshot, 'sessions' | 'selectedKey'>): BarItemReading | null {
  const needs = snapshot.sessions.filter((session) => session.activity === 'needs-input')
  const running = snapshot.sessions.filter((session) => session.activity === 'running')
  if (needs.length === 0 && running.length === 0) return null
  const text = [needs.length ? `${needs.length} waiting` : '', running.length ? `${running.length} running` : ''].filter(Boolean).join(' · ')
  const row = (session: (typeof needs)[number], tone: 'warn' | 'good'): ReadingPopoverRow => ({
    label: session.title || session.key,
    value: session.key === snapshot.selectedKey ? 'this chat' : tone === 'warn' ? 'needs you' : 'running',
    tone,
  })
  const rows: ReadingPopoverRow[] = [
    ...(needs.length ? [{ heading: true, label: 'Waiting on you' }, ...needs.slice(0, SESSION_ROW_LIMIT).map((session) => row(session, 'warn'))] : []),
    ...(running.length ? [{ heading: true, label: 'Running' }, ...running.slice(0, SESSION_ROW_LIMIT).map((session) => row(session, 'good'))] : []),
  ]
  const hidden = needs.length + running.length - rows.filter((entry) => !entry.heading).length
  return { text, tone: needs.length ? 'warn' : 'good', popover: { title: 'Sessions', rows, ...(hidden > 0 ? { footer: `+${hidden} more` } : {}) } }
}

/** The next enabled schedule, red when one last failed. */
export function nextRunReading(schedules: readonly ScheduleListing[], now = Date.now()): BarItemReading | null {
  const next = nextScheduledRun(schedules)
  const failed = schedules.filter((schedule) => schedule.enabled && [...schedule.recentRuns].sort((a, b) => b.startedAt - a.startedAt)[0]?.outcome === 'failed')
  if (!next && failed.length === 0) return null
  const waiting = schedules.filter((schedule) => schedule.enabled && schedule.nextRunAt !== undefined).sort((a, b) => a.nextRunAt! - b.nextRunAt!)
  const rows: ReadingPopoverRow[] = [
    ...(failed.length
      ? [
          { heading: true, label: 'Failed last run' },
          ...failed.slice(0, 8).map((schedule) => ({ label: schedule.name, value: 'failed', tone: 'bad' as const })),
        ]
      : []),
    ...(waiting.length
      ? [
          { heading: true, label: 'Upcoming' },
          ...waiting.slice(0, 8).map((schedule) => ({ label: schedule.name, value: formatCountdown(schedule.nextRunAt, now), tone: 'dim' as const })),
        ]
      : []),
  ]
  return {
    text: failed.length ? `${failed[0]!.name} failed${failed.length > 1 ? ` (+${failed.length - 1})` : ''}` : nextRunLine(next!, now),
    tone: failed.length ? 'bad' : 'dim',
    popover: { title: 'Schedules', rows },
  }
}
