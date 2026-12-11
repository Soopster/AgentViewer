// A report as an agent tool result: bounded Markdown, read on the call.
import { isAgentProvider } from '../provider'
import { reportMarkdown, scanLabel } from './format'
import { scanArchive } from './scanner'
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
    range: ARCHIVE_RANGES.includes(args.range as ArchiveRange) ? args.range as ArchiveRange : undefined,
    cwd: typeof args.project === 'string' ? args.project : null,
    session: typeof args.sessionId === 'string' && isAgentProvider(args.provider) ? { provider: args.provider, sessionId: args.sessionId } : null,
    options: {
      ...(typeof args.group === 'string' ? { group: args.group } : {}),
      // A tool call is not offered git totals unless it asks for that view.
      ...(args.view === 'outcomes' ? { git: 'on' } : {}),
    },
  })
  const markdown = reportMarkdown(document, 30)
  const body = markdown.length > MAX_CHARS ? `${markdown.slice(0, MAX_CHARS)}\n… cut; ask for a narrower range or one project.\n` : markdown
  return `${body}\n_${scanLabel(document)}_`
}
