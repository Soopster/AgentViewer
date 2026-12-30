// A report as an agent tool result: bounded Markdown, read on the call.
import { isAgentProvider } from '../provider'
import { exportAllData, sessionAnalytics, sessionRows, STORED_DATA, toJson, type StoredKind } from './exportAll'
import { reportCsv, reportMarkdown, scanLabel } from './format'
import { scanArchive, scanStatus } from './scanner'
import { readArchiveReport } from './service'
import { readArchive } from './store'
import { ARCHIVE_RANGES, type ArchiveRange, type ArchiveReportId } from './types'

const FIRST_SCAN_WAIT_MS = 20_000
const MAX_CHARS = 12_000

export async function archiveToolReport(report: ArchiveReportId, args: Record<string, string | number | boolean>): Promise<string> {
  // The very first call would otherwise answer from an empty archive.
  if (!(await readArchive()).finishedAt) {
    await Promise.race([scanArchive().catch(() => {}), new Promise((resolve) => setTimeout(resolve, FIRST_SCAN_WAIT_MS))])
  }
  const document = await readArchiveReport({
    report,
    view: typeof args.view === 'string' ? args.view : undefined,
    range: ARCHIVE_RANGES.includes(args.range as ArchiveRange) ? (args.range as ArchiveRange) : undefined,
    cwd: typeof args.project === 'string' ? args.project : null,
    provider: isAgentProvider(args.provider) && report !== 'session' ? args.provider : null,
    model: typeof args.model === 'string' ? args.model : null,
    from: typeof args.from === 'string' ? args.from : null,
    to: typeof args.to === 'string' ? args.to : null,
    session: typeof args.sessionId === 'string' && isAgentProvider(args.provider) ? { provider: args.provider, sessionId: args.sessionId } : null,
    options: {
      ...(typeof args.group === 'string' ? { group: args.group } : {}),
      // A tool call is not offered git totals unless it asks for that view.
      ...(args.view === 'outcomes' ? { git: 'on' } : {}),
    },
  })
  const text = args.format === 'json' ? JSON.stringify(document) : args.format === 'csv' ? reportCsv(document) : reportMarkdown(document, 200)
  // A footer would make JSON or CSV unreadable to whatever parses it.
  return args.format === 'json' || args.format === 'csv' ? page(text, args.offset) : `${page(text, args.offset)}\n_${scanLabel(document)}_`
}

/** A tool result is read by a model: one bounded slice, and where the rest starts. */
function page(text: string, offset: unknown): string {
  const start = typeof offset === 'number' && offset > 0 ? offset : 0
  const end = start + MAX_CHARS
  return `${text.slice(start, end)}${text.length > end ? `\n… ${text.length - end} more characters; call again with offset ${end}.` : ''}`
}

export async function archiveToolSessions(args: Record<string, string | number | boolean>): Promise<string> {
  const rows = await sessionRows({
    range: ARCHIVE_RANGES.includes(args.range as ArchiveRange) ? (args.range as ArchiveRange) : 'all',
    project: typeof args.project === 'string' ? args.project : null,
    provider: typeof args.provider === 'string' ? args.provider : null,
  })
  const offset = typeof args.offset === 'number' ? args.offset : 0
  const sessions = rows.slice(offset, offset + (typeof args.limit === 'number' ? args.limit : 25))
  return JSON.stringify({ total: rows.length, offset, nextOffset: offset + sessions.length < rows.length ? offset + sessions.length : null, sessions })
}

export async function archiveToolSessionAnalytics(args: Record<string, string | number | boolean>): Promise<string> {
  if (typeof args.sessionId !== 'string' || !isAgentProvider(args.provider)) throw new Error('sessionId and a known provider are required')
  return page(toJson(await sessionAnalytics(args.provider, args.sessionId), 1), args.offset)
}

export async function archiveToolData(args: Record<string, string | number | boolean>): Promise<string> {
  const kind = typeof args.kind === 'string' && Object.hasOwn(STORED_DATA, args.kind) ? (args.kind as StoredKind) : null
  return page(toJson(kind ? await STORED_DATA[kind]() : await exportAllData(), 1), args.offset)
}

export async function archiveToolRefresh(args: Record<string, string | number | boolean>): Promise<string> {
  let failure: unknown = null
  const scan = scanArchive({ full: args.full === true }).catch((error) => {
    failure = error
  })
  await Promise.race([scan, new Promise((resolve) => setTimeout(resolve, FIRST_SCAN_WAIT_MS))])
  if (failure) throw failure
  const { running, done, total, errors } = scanStatus()
  const records = Object.keys((await readArchive()).records).length
  return JSON.stringify({ finished: !running, read: done, toRead: total, unreadable: errors, onRecord: records })
}
