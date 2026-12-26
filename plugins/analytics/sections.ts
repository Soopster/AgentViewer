// The sections of the Analytics view: the open session, then reports across all of them.
import type { ArchiveReportId } from '../../lib/archive/types'

export type AnalyticsSection = 'current' | ArchiveReportId

const REPORTS: { id: AnalyticsSection; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'usage', label: 'Usage' },
  { id: 'activity', label: 'Activity' },
  { id: 'quality', label: 'Quality' },
  { id: 'edits', label: 'Edits' },
  { id: 'secrets', label: 'Secrets' },
]

/** The session surface leads with its session; the other starts on the dashboard. */
export const analyticsSections = (session: boolean): { id: AnalyticsSection; label: string }[] =>
  session ? [{ id: 'current', label: 'This session' }, { id: 'session', label: 'Health' }, ...REPORTS] : REPORTS
