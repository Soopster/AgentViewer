// The archive's entry point for hosts, the CLI and agent tools.
import { withOtherMachines } from '../panels/archiveSync'
import { importedRecords } from '../panels/chatImport'
import { applyProjectRules, mappedFolder, readProjectRules } from '../panels/projectMap'
import { importedUsageRecords } from '../panels/usageImport'
import { readTrash } from '../panels/trashStore'
import { applyAutomatedPatterns, readAutomatedPatterns } from './automated'
import { applyCustomPricing, readCustomPricing } from './pricing'
import { readDiagnostics } from './diagnostics'
import { reportMarkdown } from './format'
import { generateInsight, generateToolReview, readInsights } from './insights'
import { readOutcomes } from './outcomes'
import { translateReport } from '../i18n/languages'
import { readLanguage } from '../i18n/setting'
import { buildReport, reportWindow, type ReportExtras } from './reports'
import { scanArchive, scanStatus } from './scanner'
import { readArchive } from './store'
import type { ArchiveDocument, ArchiveRecord, ArchiveRequest } from './types'

/** A report older than this starts a scan behind the answer. */
const STALE_MS = 2 * 60_000

/** What a report needs beyond the records: git history and saved insights. */
export async function reportExtras(records: ArchiveRecord[], request: ArchiveRequest): Promise<ReportExtras> {
  const git = request.options?.git
  if (request.report === 'dashboard' && request.view === 'outcomes' && git && git !== 'off') {
    const { from, to } = reportWindow(request, Date.now())
    const scoped = request.cwd ? records.filter((record) => record.cwd?.startsWith(request.cwd!)) : records
    return {
      outcomes: await readOutcomes(
        scoped.filter((record) => (record.endedAt ?? record.modified) >= from),
        from || Date.parse('2000-01-01'),
        to,
        git === 'github',
      ),
    }
  }
  if (request.report === 'quality' && request.view === 'friction') return { insights: await readInsights(), diagnostics: await readDiagnostics() }
  if (request.report === 'session' || (request.report === 'quality' && request.view === 'insights')) return { insights: await readInsights() }
  return {}
}

export async function readArchiveReport(request: ArchiveRequest, options: { refresh?: boolean; scan?: () => void } = {}): Promise<ArchiveDocument> {
  const state = await readArchive()
  const scan = scanStatus()
  const finishedAt = Math.max(state.finishedAt ?? 0, scan.finishedAt ?? 0) || null
  let running = scan.running
  if (options.refresh !== false && !running && (!finishedAt || Date.now() - finishedAt > STALE_MS)) {
    if (options.scan) options.scan()
    else void scanArchive().catch(() => {})
    running = true
  }
  const trash = await readTrash()
  const records = (await withOtherMachines([...Object.values(state.records), ...(await importedRecords()), ...(await importedUsageRecords())])).filter(
    (record) => !trash[record.key],
  )
  // Git outcomes read the real folders; the report groups by the mapped ones.
  const extras = await reportExtras(records, request)
  const rules = await readProjectRules()
  const asked = rules.length && request.cwd ? { ...request, cwd: mappedFolder(request.cwd, rules) } : request
  return translateReport(
    buildReport(
      applyProjectRules(applyCustomPricing(applyAutomatedPatterns(records, await readAutomatedPatterns()), await readCustomPricing()), rules),
      asked,
      { ...scanStatus(), running, finishedAt },
      Date.now(),
      extras,
    ),
    await readLanguage(),
  )
}

/** Asks a model about this scope and keeps the answer: one session's tool calls, or the quality report. Spends usage. */
export async function generateArchiveInsight(request: ArchiveRequest): Promise<{ id: string }> {
  const records = Object.values((await readArchive()).records)
  if (request.report === 'session') {
    const record = records.find((entry) => entry.provider === request.session?.provider && entry.sessionId === request.session?.sessionId)
    if (!record) throw new Error('This session has not been read yet.')
    return { id: (await generateToolReview(record)).id }
  }
  if (request.view === 'friction') {
    const shown = buildReport(records, request, scanStatus(), Date.now(), await reportExtras(records, request))
    const day = shown.controls.find((control) => control.id === 'day')?.value
    if (!day || day === 'all') throw new Error('Pick one day to summarise.')
    return { id: (await generateInsight(reportMarkdown(shown, 40), 'friction', request.options?.focus, day)).id }
  }
  const parts = (['health', 'patterns', 'friction'] as const).map((view) =>
    reportMarkdown(buildReport(records, { ...request, report: 'quality', view, options: { ...request.options, day: 'all' } }, scanStatus()), 20),
  )
  return { id: (await generateInsight(parts.join('\n'), request.options?.template, request.options?.focus)).id }
}
