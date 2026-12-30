// The reports, as pure functions of the derived records. Both renderers, the CLI
// and the agent tools draw the same blocks.
import { localDay } from '../derive'
import type { ArchiveOutcomes } from '../outcomes'
import type { ArchiveControl, ArchiveDocument, ArchiveRange, ArchiveRecord, ArchiveReportId, ArchiveRequest, ArchiveScanStatus } from '../types'
import { RANGE_DAYS } from '../types'
import { activityReport } from './activity'
import { dashboardReport } from './dashboard'
import type { Diagnostic } from '../diagnostics'
import { editsReport } from './edits'
import { qualityReport, type ArchiveInsight } from './quality'
import { secretsReport } from './secrets'
import { sessionReport } from './session'
import { projectName, projectRoot, type ReportContext, type Window } from './shared'
import { usageReport } from './usage'

export { concurrency } from './spans'
export { dayAxis, projectRoot } from './shared'
export type { ArchiveInsight } from './quality'

export const REPORT_TITLES: Record<ArchiveReportId, string> = {
  usage: 'Usage & costs',
  dashboard: 'Dashboard',
  activity: 'Activity',
  quality: 'Session quality',
  edits: 'Recent edits',
  secrets: 'Secret scan',
  session: 'Session health',
}

export const REPORT_VIEWS: Record<ArchiveReportId, { id: string; label: string }[]> = {
  usage: [
    { id: 'overview', label: 'Overview' },
    { id: 'coverage', label: 'Agent coverage' },
  ],
  dashboard: [
    { id: 'overview', label: 'Overview' },
    { id: 'shape', label: 'Shape & velocity' },
    { id: 'tools', label: 'Tools & skills' },
    { id: 'agents', label: 'Agents' },
    { id: 'outcomes', label: 'Outcomes' },
  ],
  activity: [{ id: 'overview', label: 'Overview' }],
  quality: [
    { id: 'health', label: 'Session health' },
    { id: 'patterns', label: 'Patterns' },
    { id: 'friction', label: 'Friction log' },
    { id: 'insights', label: 'Insights' },
  ],
  edits: [{ id: 'files', label: 'Files' }],
  secrets: [
    { id: 'definite', label: 'Definite' },
    { id: 'all', label: 'With candidates' },
  ],
  session: [{ id: 'session', label: 'Session' }],
}

export function rangeStart(range: ArchiveRange, now: number): number {
  if (range === 'all') return 0
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - (RANGE_DAYS[range] - 1))
  return start.getTime()
}

const dayStart = (day: string | null | undefined) => (day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T00:00:00`).getTime() : NaN)

export function reportWindow(request: ArchiveRequest, now: number): Omit<Window, 'records'> {
  const custom = dayStart(request.from)
  const from = Number.isNaN(custom) ? rangeStart(request.range ?? '30d', now) : custom
  const end = dayStart(request.to)
  const to = Number.isNaN(end) ? now : Math.min(now, end + 86_399_999)
  return { from, to: Math.max(from, to), now, fromDay: from ? localDay(from) : '0000', toDay: localDay(Math.max(from, to)) }
}

export type ReportExtras = { outcomes?: ArchiveOutcomes | null; insights?: readonly ArchiveInsight[]; diagnostics?: readonly Diagnostic[] }

export function buildReport(
  records: readonly ArchiveRecord[],
  request: ArchiveRequest,
  scan: ArchiveScanStatus,
  now = Date.now(),
  extras: ReportExtras = {},
): ArchiveDocument {
  const range = request.range ?? '30d'
  const views = REPORT_VIEWS[request.report]
  const view = views.some((entry) => entry.id === request.view) ? request.view! : views[0].id
  const root = projectRoot(request.cwd ?? null)
  const providers = [...new Set(records.map((record) => record.provider))].sort()
  const projects = [...new Set(records.map((record) => projectRoot(record.cwd)).filter(Boolean))].sort((a, b) => projectName(a).localeCompare(projectName(b)))
  const models = [...new Set(records.flatMap((record) => record.usage.map((bucket) => bucket.model)))].sort()
  const chosenProject = request.options?.project && projects.includes(request.options.project) ? request.options.project : ''
  const scope = root || chosenProject
  const model = request.model && models.includes(request.model) ? request.model : null
  const machines = [...new Set(records.flatMap((record) => (record.machine ? [record.machine] : [])))].sort()
  // 'local' is this machine, whose records carry no name.
  const machine = ['local', ...machines].find((entry) => entry === request.options?.machine) ?? ''
  let selected = records.filter((record) => {
    if (machine && (record.machine ?? 'local') !== machine) return false
    if (request.provider && record.provider !== request.provider) return false
    if (!scope) return true
    const own = projectRoot(record.cwd)
    return own === scope || own.startsWith(`${scope}/`) || own.startsWith(`${scope}\\`)
  })
  // A model filter keeps the sessions that used it, and only that model's usage.
  if (model)
    selected = selected.flatMap((record) => {
      const usage = record.usage.filter((bucket) => bucket.model === model)
      return usage.length ? [{ ...record, usage }] : []
    })

  const controls: ArchiveControl[] = []
  const option: ReportContext['option'] = (id, label, choices, fallback) => {
    const asked = request.options?.[id]
    const value = choices.some(([key]) => key === asked) ? asked! : (fallback ?? choices[0]?.[0] ?? '')
    if (!controls.some((control) => control.id === id)) controls.push({ id, label, value, options: choices.map(([key, text]) => ({ id: key, label: text })) })
    return value
  }
  const window: Window = { records: selected, ...reportWindow(request, now) }
  const context: ReportContext = { request: { ...request, range }, view, window, option }

  const blocks =
    request.report === 'usage'
      ? usageReport(context)
      : request.report === 'dashboard'
        ? dashboardReport(context, extras.outcomes ?? null)
        : request.report === 'activity'
          ? activityReport(context)
          : request.report === 'quality'
            ? qualityReport(context, extras.insights ?? [], extras.diagnostics ?? [])
            : request.report === 'edits'
              ? editsReport(context, request.options?.path)
              : request.report === 'secrets'
                ? secretsReport(context)
                : sessionReport(
                    records.find((record) => record.provider === request.session?.provider && record.sessionId === request.session?.sessionId),
                    extras.insights,
                  )

  if (request.report !== 'session') {
    if (!root)
      controls.push({
        id: 'project',
        label: 'Project',
        value: chosenProject,
        options: [{ id: '', label: 'All' }, ...projects.map((id) => ({ id, label: projectName(id) }))],
      })
    controls.push({
      id: 'provider',
      label: 'Agent',
      value: request.provider ?? '',
      options: [{ id: '', label: 'All' }, ...providers.map((id) => ({ id, label: id }))],
    })
    if (machines.length)
      controls.push({
        id: 'machine',
        label: 'Machine',
        value: machine,
        options: [{ id: '', label: 'All' }, { id: 'local', label: 'This machine' }, ...machines.map((id) => ({ id, label: id }))],
      })
    if (models.length)
      controls.push({ id: 'model', label: 'Model', value: model ?? '', options: [{ id: '', label: 'All' }, ...models.map((id) => ({ id, label: id }))] })
  }
  const subtitle =
    request.report === 'session'
      ? (records.find((record) => record.sessionId === request.session?.sessionId)?.title ?? 'Session')
      : [scope ? projectName(scope) : 'All projects', `${selected.length} sessions on record`].join(' · ')
  const custom = request.from || request.to ? { from: window.fromDay, to: window.toDay } : null
  return { report: request.report, view, views, title: REPORT_TITLES[request.report], subtitle, range, window: custom, controls, blocks, scan }
}
