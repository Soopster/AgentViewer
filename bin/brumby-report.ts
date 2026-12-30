// `brumby report`: the session archive from a shell. Needs no daemon: it
// reads the same archive the apps write, scanning first when it is stale.
import { applyCustomPricing, readCustomPricing } from '../lib/archive/pricing'
import { applyAutomatedPatterns, readAutomatedPatterns } from '../lib/archive/automated'
import { sessionRow } from '../lib/archive/rows'
import { reportCsv, reportMarkdown } from '../lib/archive/format'
import { translateReport } from '../lib/i18n/languages'
import { readLanguage } from '../lib/i18n/setting'
import { buildReport, rangeStart, REPORT_VIEWS } from '../lib/archive/reports'
import { generateArchiveInsight, reportExtras } from '../lib/archive/service'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { exportAllData, sessionAnalytics, STORED_DATA, toJson, type StoredKind } from '../lib/archive/exportAll'
import { scanArchive, scanStatus } from '../lib/archive/scanner'
import { readArchive } from '../lib/archive/store'
import { periodDocuments } from '../lib/archive/periodExport'
import { importedUsageRecords } from '../lib/panels/usageImport'
import { readAnnotations } from '../lib/sessionAnnotations.mjs'
import { applyProjectRules, mappedFolder, readProjectRules } from '../lib/panels/projectMap'
import { ARCHIVE_RANGES, type ArchiveRange, type ArchiveReportId, type ArchiveRequest } from '../lib/archive/types'
import { rebuildViewSessionIndex } from '../lib/sessionIndexOperations'
import { INDEXABLE_PROVIDER_IDS } from '../lib/extensions/providers/catalog'

const STALE_MS = 2 * 60_000

const HELP = `Usage: brumby report <command> [options]

Reports:
  usage      Tokens and cost (views: ${REPORT_VIEWS.usage.map((v) => v.id).join(', ')})
  dashboard  Activity calendar, shape, tools, agents, outcomes (views: ${REPORT_VIEWS.dashboard.map((v) => v.id).join(', ')})
  activity   When agents ran (views: ${REPORT_VIEWS.activity.map((v) => v.id).join(', ')})
  quality    Health, friction and patterns (views: ${REPORT_VIEWS.quality.map((v) => v.id).join(', ')})
  edits      Recently changed files (views: ${REPORT_VIEWS.edits.map((v) => v.id).join(', ')})
  secrets    Credentials found in transcripts (views: ${REPORT_VIEWS.secrets.map((v) => v.id).join(', ')})

  session <session-id> --provider <id>  One session's health, friction and tool sequences
  analytics <session-id> --provider <id>  One session's tokens, cost, tools, files and timing (JSON)
  all        Every report and view at once (Markdown, --json or --csv)
  data       Everything on record as one JSON document: session records, imported usage and chats,
             insights, labels, trash, project rules, recall, friction links and image text;
             --only <kind> for one of them

Other:
  insight    Ask a model about the quality report and save the answer (spends usage);
             --template overview|prompts|context|tools --focus <text>, or
             insight <session-id> --provider <id> to judge that session's tool calls
  refresh    Read changed sessions now (--full re-reads all); also: scan
  export-sessions    One row per session as JSON (--format ndjson), content-free;
             filters: --range --project --provider --outcome <o> --grade <g> --has-secret --min-messages <n> --label <l>
  statusline One line: today's cost and tokens, for a shell prompt or status bar
  hour <YYYY-MM-DD-HH> | day <YYYY-MM-DD> | digest --from <day> --to <day>
             One document per closed UTC hour with activity, usage and a checksum
  conversations [<session-id>]   Visible user and assistant text as JSON lines, secrets redacted;
             filters: --range --project --provider
  export <session-id> --provider <id> [--format markdown|html] [--file|--gist|--public-gist] [--no-tools]

Options:
  --view <id>       View of the report
  --range <r>       ${ARCHIVE_RANGES.join(', ')} (default 30d; statusline 1d)
  --from <day>      Start of a custom window, YYYY-MM-DD
  --to <day>        End of a custom window
  --set <id=value>  A report's own choice, e.g. --set measure=user (repeatable)
  --project [dir]   Only this project (default: the current directory)
  --provider <id>   Only this agent
  --model <name>    Only this model
  --group <g>       Usage split: project, model, agent
  --metric <m>      Usage as cost or tokens
  --limit <n>       Rows per section (default 40)
  --json            The report's data as JSON
  --csv             The report's numbers as CSV (dashboard: every page)
  --no-scan         Answer from what is on record
  --out <file>      Write to a file (0600) instead of the terminal`

const args = process.argv.slice(2)

function option(name: string): string | undefined {
  const at = args.indexOf(`--${name}`)
  if (at < 0) return undefined
  const value = args[at + 1]
  return value && !value.startsWith('--') ? value : ''
}

function fail(message: string, code = 2): never {
  console.error(message)
  process.exit(code)
}

/** Standard output, or the --out file. */
async function emit(text: string): Promise<void> {
  const out = option('out')
  if (out === undefined) {
    process.stdout.write(text)
    return
  }
  if (!out) fail('--out takes a file path')
  const target = path.resolve(process.env.BRUMBY_CALLER_CWD || process.cwd(), out)
  await writeFile(target, text, { mode: 0o600 })
  console.error(`Wrote ${target}`)
}

async function refresh(force: boolean, quiet: boolean) {
  const { finishedAt } = await readArchive()
  if (args.includes('--no-scan') || (!force && finishedAt && Date.now() - finishedAt < STALE_MS)) return
  const show = !quiet && process.stderr.isTTY
  // For the web server, which shows it on the page.
  const progress = args.includes('--progress') ? setInterval(() => console.log(JSON.stringify(scanStatus())), 500) : undefined
  const timer = show
    ? setInterval(() => {
        const { done, total } = scanStatus()
        if (total) process.stderr.write(`\rReading sessions ${done}/${total}…`)
      }, 200)
    : null
  try {
    await scanArchive({ full: args.includes('--full') })
  } finally {
    clearInterval(progress)
    if (timer) {
      clearInterval(timer)
      process.stderr.write('\r\x1b[K')
    }
  }
}

async function main() {
  const command = args[0]
  if (!command || command === 'help' || args.includes('--help')) {
    console.log(HELP)
    return
  }
  const provider = option('provider')
  if (provider !== undefined && !(INDEXABLE_PROVIDER_IDS as readonly string[]).includes(provider)) {
    fail(`--provider takes one of: ${INDEXABLE_PROVIDER_IDS.join(', ')}`)
  }

  if (command === 'data') {
    await refresh(false, true)
    const only = option('only')
    if (only !== undefined && !Object.hasOwn(STORED_DATA, only)) fail(`--only takes: ${Object.keys(STORED_DATA).join(', ')}`)
    await emit(`${toJson(only ? await STORED_DATA[only as StoredKind]() : await exportAllData())}\n`)
    return
  }

  if (command === 'analytics') {
    const sessionId = args[1]
    if (!sessionId || sessionId.startsWith('--') || !provider) fail('Usage: brumby report analytics <session-id> --provider <id>')
    await refresh(false, true)
    await emit(`${toJson(await sessionAnalytics(provider as NonNullable<ArchiveRequest['session']>['provider'], sessionId))}\n`)
    return
  }

  // The web server's rebuild of the search index: what to rebuild as JSON in, the result as JSON out.
  if (command === 'index') {
    console.log(JSON.stringify(await rebuildViewSessionIndex(JSON.parse(args[1] ?? '{}'))))
    return
  }

  if (command === 'scan' || command === 'refresh') {
    await refresh(true, args.includes('--json'))
    const status = scanStatus()
    if (args.includes('--progress')) {
      console.log(JSON.stringify(status))
      return
    }
    const records = Object.keys((await readArchive()).records).length
    console.log(
      args.includes('--json')
        ? JSON.stringify({ read: status.done, onRecord: records, errors: status.errors })
        : `Read ${status.done} changed sessions; ${records} on record${status.errors ? `; ${status.errors} unreadable` : ''}.`,
    )
    return
  }

  if (command === 'export') {
    const sessionId = args[1]
    if (!sessionId || sessionId.startsWith('--')) fail('Usage: brumby report export <session-id> --provider <id>')
    if (!provider) fail('--provider is required for export')
    const format = option('format') || 'markdown'
    if (format !== 'markdown' && format !== 'html') fail('--format takes markdown or html')
    const { exportSession } = await import('../lib/archive/export')
    const record = Object.values((await readArchive()).records).find((entry) => entry.sessionId === sessionId && entry.provider === provider)
    const target = args.includes('--public-gist') ? 'gist-public' : args.includes('--gist') ? 'gist' : args.includes('--file') ? 'file' : 'text'
    const result = await exportSession({
      provider: provider as ArchiveRequest['provider'] & string,
      sessionId,
      providerInstanceId: record?.providerInstanceId,
      title: record?.title,
      includeTools: !args.includes('--no-tools'),
      target,
      format,
    })
    await emit(result.content ?? `${result.location}\n`)
    if (result.redacted) console.error(`${result.redacted} secret(s) redacted`)
    return
  }

  if (command === 'insight') {
    await refresh(false, args.includes('--json'))
    const sessionId = args[1] && !args[1].startsWith('--') ? args[1] : undefined
    if (sessionId && !provider) fail('--provider is required for a session')
    const request: ArchiveRequest = sessionId
      ? { report: 'session', session: { provider: provider as NonNullable<ArchiveRequest['session']>['provider'], sessionId } }
      : {
          report: 'quality',
          range: (option('range') as ArchiveRange) || '30d',
          options: { template: option('template') || 'overview', focus: option('focus') || '' },
        }
    const { id } = await generateArchiveInsight(request)
    const shown: ArchiveRequest = sessionId ? request : { report: 'quality', view: 'insights', options: { insight: id } }
    const records = Object.values((await readArchive()).records)
    process.stdout.write(reportMarkdown(buildReport(records, shown, scanStatus(), Date.now(), await reportExtras(records, shown))))
    return
  }

  if (command === 'export-sessions') {
    await refresh(false, true)
    const range = (option('range') || 'all') as ArchiveRange
    if (!(ARCHIVE_RANGES as readonly string[]).includes(range)) fail(`--range takes: ${ARCHIVE_RANGES.join(', ')}`)
    const since = rangeStart(range, Date.now())
    const project = option('project')
    const root = project === undefined ? null : project || process.env.BRUMBY_CALLER_CWD || process.cwd()
    const minimum = Number(option('min-messages') || 0)
    const rows = Object.values((await readArchive()).records)
      .filter(
        (record) =>
          (record.endedAt ?? record.modified) >= since &&
          (!provider || record.provider === provider) &&
          (!root || record.cwd?.startsWith(root)) &&
          (!option('outcome') || record.health.outcome === option('outcome')) &&
          (!option('grade') || record.health.grade === option('grade')) &&
          (!args.includes('--has-secret') || record.secrets.length > 0) &&
          record.prompts + record.replies >= minimum,
      )
      .sort((a, b) => (b.endedAt ?? b.modified) - (a.endedAt ?? a.modified))
      .map((record) => ({ ...sessionRow(record), ...readAnnotations()[record.sessionId] }))
      .filter((row) => !option('label') || (row as { labels?: string[] }).labels?.includes(option('label')!))
    await emit(option('format') === 'ndjson' ? rows.map((row) => `${JSON.stringify(row)}\n`).join('') : `${JSON.stringify({ sessions: rows }, null, 2)}\n`)
    return
  }

  if (command === 'hour' || command === 'day' || command === 'digest') {
    await refresh(false, true)
    const records = [...Object.values((await readArchive()).records), ...(await importedUsageRecords())]
    const documents = periodDocuments(
      applyProjectRules(records, await readProjectRules()),
      command,
      command === 'digest' ? [option('from') ?? '', option('to') ?? ''] : [args[1] ?? ''],
    )
    await emit(`${JSON.stringify(documents, null, 2)}\n`)
    return
  }

  if (command === 'conversations') {
    await refresh(false, true)
    const range = (option('range') || 'all') as ArchiveRange
    if (!(ARCHIVE_RANGES as readonly string[]).includes(range)) fail(`--range takes: ${ARCHIVE_RANGES.join(', ')}`)
    const since = rangeStart(range, Date.now())
    const project = option('project')
    const root = project === undefined ? null : project || process.env.BRUMBY_CALLER_CWD || process.cwd()
    const only = args[1]?.startsWith('--') ? undefined : args[1]
    const { listViewSessionMessages } = await import('../lib/sessionReads')
    const { sharedChat } = await import('../lib/archive/replica')
    const { readTrash } = await import('../lib/panels/trashStore')
    const trash = await readTrash()
    const records = Object.values((await readArchive()).records).filter(
      (record) =>
        !trash[record.key] &&
        (only ? record.sessionId === only : (record.endedAt ?? record.modified) >= since && (!root || record.cwd?.startsWith(root))) &&
        (!provider || record.provider === provider),
    )
    if (only && !records.length) fail(`No session ${only} on record.`, 1)
    let unread = 0
    const lines: string[] = []
    for (const record of records) {
      const messages = await listViewSessionMessages(record.sessionId, { offset: 0, limit: 100_000 }, record.provider, record.providerInstanceId).catch(
        () => null,
      )
      if (!messages) {
        unread += 1
        continue
      }
      const { id: _id, source, ...chat } = sharedChat(record, messages)
      lines.push(`${JSON.stringify({ provider: source, sessionId: record.sessionId, project: record.cwd, ...chat })}\n`)
    }
    await emit(lines.join(''))
    if (unread) console.error(`${unread} sessions could not be read`)
    return
  }

  const statusline = command === 'statusline'
  const everything = command === 'all'
  const report = (statusline ? 'usage' : everything ? 'dashboard' : command) as ArchiveReportId
  if (!Object.hasOwn(REPORT_VIEWS, report)) fail(`Unknown command "${command}".\n\n${HELP}`)
  const view = option('view')
  if (view !== undefined && !REPORT_VIEWS[report].some((entry) => entry.id === view)) {
    fail(`--view for ${report} takes: ${REPORT_VIEWS[report].map((entry) => entry.id).join(', ')}`)
  }
  const range = option('range') ?? (statusline ? '1d' : '30d')
  if (!(ARCHIVE_RANGES as readonly string[]).includes(range)) fail(`--range takes: ${ARCHIVE_RANGES.join(', ')}`)
  const project = option('project')

  // A status line is run on every prompt: it never waits for a scan.
  if (!statusline) await refresh(false, args.includes('--json'))
  const sessionId = report === 'session' ? args[1] : undefined
  if (report === 'session' && (!sessionId || sessionId.startsWith('--') || !provider)) fail('Usage: brumby report session <session-id> --provider <id>')
  const options: Record<string, string> = {}
  for (let at = args.indexOf('--set'); at >= 0; at = args.indexOf('--set', at + 1)) {
    const [id, ...value] = (args[at + 1] ?? '').split('=')
    if (!id || !value.length) fail('--set takes id=value')
    options[id] = value.join('=')
  }
  for (const id of ['group', 'metric']) {
    const value = option(id)
    if (value) options[id] = value
  }
  const state = await readArchive()
  const request: ArchiveRequest = {
    report,
    view,
    range: range as ArchiveRange,
    cwd: project === undefined ? null : project || process.env.BRUMBY_CALLER_CWD || process.cwd(),
    provider: provider as ArchiveRequest['provider'],
    model: option('model') || null,
    from: option('from') || null,
    to: option('to') || null,
    session: sessionId ? { provider: provider as ArchiveRequest['provider'] & string, sessionId } : null,
    options,
  }
  const stored = Object.values(state.records)
  const extras = await reportExtras(stored, request)
  const rules = await readProjectRules()
  const records = applyProjectRules(
    applyCustomPricing(applyAutomatedPatterns([...stored, ...(await importedUsageRecords())], await readAutomatedPatterns()), await readCustomPricing()),
    rules,
  )
  if (request.cwd) request.cwd = mappedFolder(request.cwd, rules)
  const spoken = await readLanguage()
  const document = translateReport(buildReport(records, request, { ...scanStatus(), finishedAt: state.finishedAt }, Date.now(), extras), spoken)

  if (statusline) {
    const since = rangeStart(range as ArchiveRange, Date.now())
    const sessions = Object.values(state.records).filter((record) => record.usage.length && (record.endedAt ?? 0) >= since).length
    const tiles = document.blocks.flatMap((block) => (block.kind === 'tiles' ? block.tiles : []))
    const value = (label: string) => tiles.find((tile) => tile.label === label)?.value ?? '0'
    console.log(
      args.includes('--json')
        ? JSON.stringify({ range, cost: value('Total Cost'), input: value('Total Input'), output: value('Output Tokens'), sessions: String(sessions) })
        : `${value('Total Cost')} ${range === '1d' ? 'today' : range} · ${value('Total Input')} in / ${value('Output Tokens')} out · ${sessions} sessions`,
    )
    return
  }
  const limit = Math.max(1, Number(option('limit') || (everything ? 1_000_000 : 40)) || 40)
  // `all` is every view of every report; the others are one view, except a dashboard CSV, which is every page.
  const wanted = everything
    ? (Object.keys(REPORT_VIEWS) as ArchiveReportId[]).filter((id) => id !== 'session')
    : report === 'dashboard' && !view && args.includes('--csv')
      ? [report]
      : []
  const documents = wanted.length
    ? await Promise.all(
        wanted.flatMap((id) =>
          REPORT_VIEWS[id].map(async (entry) => {
            const asked = { ...request, report: id, view: entry.id }
            return translateReport(
              buildReport(records, asked, { ...scanStatus(), finishedAt: state.finishedAt }, Date.now(), await reportExtras(stored, asked)),
              spoken,
            )
          }),
        ),
      )
    : [document]
  if (args.includes('--csv')) await emit(reportCsv(documents))
  else if (args.includes('--json')) await emit(`${JSON.stringify(everything ? documents : document, null, 2)}\n`)
  else await emit(documents.map((entry) => reportMarkdown(entry, limit)).join('\n'))
}

main().then(
  () => process.exit(0),
  (error) => fail(error instanceof Error ? error.message : String(error), 1),
)
