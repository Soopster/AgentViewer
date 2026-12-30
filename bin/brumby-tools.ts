// `brumby import | friction | semantic | trash | prune`.
import { mkdir, writeFile } from 'node:fs/promises'
import { captureRun } from '../lib/archive/capture'
import { checkDatabase, compactDatabase, databaseFiles } from '../lib/archive/maintenance'
import { pushClickHouse, pushPostgres, pushPostgresRecords, pushPostgresTranscripts, sharedChat, type SharedChat } from '../lib/archive/replica'
import { configureSync, dumpRecords, pullMachine, publishRecords, readOtherMachines } from '../lib/panels/archiveSync'
import { imageSearch, scanImages } from '../lib/panels/imageSearch'
import { readEntries, recall, recallBrief } from '../lib/panels/recall'
import { isAgentProvider } from '../lib/provider'
import { readArchive } from '../lib/archive/store'
import { scanArchive } from '../lib/archive/scanner'
import { importChats } from '../lib/panels/chatImport'
import { frictionIssues, frictionPatterns } from '../lib/panels/frictionIssues'
import { buildIndex, configureEmbeddings, searchSessions, type SearchMode } from '../lib/panels/semanticSearch'
import { deleteTrashed, pruneMatches, trashedFrom, type PruneFilter } from '../lib/panels/sessionTrash'
import { importCursorUsage, importXaiCsv } from '../lib/panels/usageImport'
import { readRawSession, uploadRawSession } from '../lib/archive/rawSession'
import { findSessions, FILTER_HELP } from '../lib/panels/sessionFilter'
import { mapProject, projectInventory, readProjectRules, unmapProject } from '../lib/panels/projectMap'
import path from 'node:path'
import { SETUP_AGENTS, sessionStartNote, setupAgents, type SetupAgent } from '../lib/archive/agentSetup'
import { automatedFile, readAutomatedPatterns } from '../lib/archive/automated'
import { listViewSessionMessages } from '../lib/sessionReads'
import { textOfMessage } from '../lib/sessionGoals'
import { redactText } from '../lib/archive/secrets'
import { knownPriceForModel } from '../lib/analytics'
import { pricingFile, readCustomPricing } from '../lib/archive/pricing'
import { appendDiagnostic } from '../lib/archive/diagnostics'
import { addToTrash, readTrash, removeFromTrash } from '../lib/panels/trashStore'

const HELP = `Usage:
  brumby import <export | folder>     Claude.ai/ChatGPT export, or another agent's history (~/.gemini)
  brumby friction [list] [--project <path>] [--json]
  brumby friction append --source <name> --message <text> [--at <time>] [--id <uuid>]
                     Record a failure that happened outside an agent session
  brumby automated [list] | add prefix|substring|exact <text> | remove <text>
                     First prompts that mark a session as automated
  brumby pricing [list] | set <model> --input <$/Mtok> --output <$/Mtok> [--cache-read <n>] [--cache-write <n>]
                     | alias <model> <priced-model> | remove <model>
                     Your own prices for models the built-in list lacks; reports use them from now on
  brumby agent setup [--agent claude|codex] [--check] [--force] [--print] [--no-mcp]
                     Install the past-conversation search skill, MCP server and Claude session-start hook
  brumby friction file <id> --yes                     Create a GitHub issue
  brumby friction link <id> <url> | unlink <id>
  brumby semantic configure <url> <model>             e.g. http://localhost:11434/v1 nomic-embed-text
  brumby semantic build | search <text> [--mode words|meaning|hybrid] [--sort recency] [--project <name>] [--since 7d|YYYY-MM-DD] [--limit <n>] [--context <n>] [--json]
  brumby trash [list] | restore <id> | empty --yes
  brumby prune [--agent <p>] [--project <s>] [--before YYYY-MM-DD] [--max-messages <n>] [--first-message <s>] [--yes]
                     Moves matching sessions to the trash; without --yes only lists them.
  brumby projects [list] [--json] | map <folder> <name> | unmap <folder>
  brumby recall list|brief [<words>] [--project <path>] | extract <session-id> --provider <p> | accept <id> | delete <id>
  brumby images scan | search <text>                  Text inside session images (needs tesseract)
  brumby sync configure <folder|s3://…> | publish | pull <host> | status
                     One archive across machines: a shared folder, an S3 bucket (aws CLI) or SSH
  brumby usage-import cursor [--days <n>] [--email <e>] | grok <csv>
                     Billed usage from Cursor's Admin API (CURSOR_ADMIN_API_KEY) or an xAI export
  brumby replica postgres|clickhouse <url>            Push content-free session rows
  brumby replica postgres <url> --records [--transcripts]
                     Push report records (and secret-redacted transcripts) for a shared web view:
                     run brumby web with BRUMBY_ARCHIVE_DATABASE=<url>
  brumby raw export <session-id> [--out <file>] | upload <session-id> <url> [--reveal]
                     A Claude session's own entries, secrets redacted (token: BRUMBY_RAW_TOKEN)
  brumby find [words and filters] [--json]
                     Sessions matching AgentsView's list filters
  brumby db stats | check | compact --yes
  brumby capture --provider claude|codex [--result <file>] -- <command…>`

const all = process.argv.slice(2)
// Everything after `--` is the captured command, never this tool's flags.
const split = all.indexOf('--')
const args = split < 0 ? all : all.slice(0, split)
const captured = split < 0 ? [] : all.slice(split + 1)
const flag = (name: string) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? args[at + 1] : undefined
}
const has = (name: string) => args.includes(`--${name}`)
const positional = args.filter(
  (arg, at) =>
    !arg.startsWith('--') &&
    !(
      at > 0 &&
      args[at - 1].startsWith('--') &&
      !['--yes', '--json', '--records', '--transcripts', '--reveal', '--check', '--force', '--print', '--no-mcp', '--json'].includes(args[at - 1])
    ),
)
const [command, verb, ...rest] = positional
const print = (value: unknown) => console.log(JSON.stringify(value))

async function main() {
  if (has('help') || !command) {
    console.log(HELP)
    return
  }
  if (command === 'import') {
    if (!verb) throw new Error('Give the export file.')
    const counts = await importChats(verb)
    console.log(`Imported ${counts.added} new, ${counts.updated} updated, ${counts.unchanged} unchanged`)
  } else if (command === 'friction') {
    if (!verb || verb === 'list') {
      await scanArchive()
      const records = Object.values((await readArchive()).records)
      const project = flag('project')
      const list = frictionPatterns(project ? records.filter((record) => record.cwd?.startsWith(project)) : records).slice(0, 50)
      if (has('json')) print(list.map(({ hits: _hits, ...pattern }) => pattern))
      else
        for (const pattern of list)
          console.log(`${pattern.id}  ×${String(pattern.count).padEnd(4)} ${pattern.kind.padEnd(14)} ${pattern.text.replace(/\s+/g, ' ').slice(0, 90)}`)
    } else if (verb === 'append') {
      const at = flag('at')
      const entry = await appendDiagnostic({
        source: flag('source') ?? '',
        message: flag('message') ?? '',
        at: at ? Date.parse(at) : undefined,
        id: flag('id'),
      })
      print({ id: entry.id, at: new Date(entry.at).toISOString() })
    } else if (['file', 'link', 'unlink'].includes(verb)) {
      if (verb === 'file' && !has('yes')) throw new Error('This creates a GitHub issue. Add --yes.')
      console.log(await frictionIssues.act({ panel: 'friction-issues', action: verb, id: rest[0], value: rest[1] }))
    } else throw new Error(HELP)
  } else if (command === 'automated') {
    const patterns = await readAutomatedPatterns()
    const kinds = { prefix: 'prefixes', substring: 'substrings', exact: 'exactMatches' } as const
    if (!verb || verb === 'list') console.log(JSON.stringify(patterns, null, 2))
    else if (verb === 'add' || verb === 'remove') {
      if (verb === 'add') {
        const kind = kinds[rest[0] as keyof typeof kinds]
        const text = rest.slice(1).join(' ').trim()
        if (!kind || !text) throw new Error(HELP)
        patterns[kind] = [...new Set([...patterns[kind], text])]
      } else for (const kind of Object.values(kinds)) patterns[kind] = patterns[kind].filter((entry) => entry !== rest.join(' ').trim())
      await mkdir(path.dirname(automatedFile()), { recursive: true })
      await writeFile(automatedFile(), JSON.stringify(patterns), { mode: 0o600 })
      console.log('Saved. Reports use it from now on.')
    } else throw new Error(HELP)
  } else if (command === 'pricing') {
    const pricing = await readCustomPricing()
    if (!verb || verb === 'list') console.log(JSON.stringify(pricing, null, 2))
    else {
      const model = rest[0]
      if (!model) throw new Error(HELP)
      if (verb === 'remove') delete pricing[model]
      else if (verb === 'alias') {
        if (!rest[1] || !knownPriceForModel(rest[1])) throw new Error('Name a model the built-in list prices.')
        pricing[model] = { priceAs: rest[1] }
      } else if (verb === 'set') {
        const rate = (name: string) => {
          const value = flag(name)
          if (value === undefined) return undefined
          const n = Number(value)
          if (!Number.isFinite(n) || n < 0) throw new Error(`--${name} takes a price in dollars per million tokens.`)
          return n
        }
        pricing[model] = { input: rate('input') ?? 0, output: rate('output') ?? 0, cacheRead: rate('cache-read'), cacheWrite: rate('cache-write') }
      } else throw new Error(HELP)
      await mkdir(path.dirname(pricingFile()), { recursive: true })
      await writeFile(pricingFile(), JSON.stringify(pricing), { mode: 0o600 })
      console.log('Saved. Reports use it from now on.')
    }
  } else if (command === 'agent') {
    if (verb === 'session-start') console.log(sessionStartNote())
    else if (verb === 'setup') {
      const agent = flag('agent')
      if (agent && !(SETUP_AGENTS as readonly string[]).includes(agent)) throw new Error('--agent takes claude or codex.')
      for (const line of await setupAgents({
        agents: agent ? [agent as SetupAgent] : undefined,
        check: has('check'),
        force: has('force'),
        print: has('print'),
        mcp: !has('no-mcp'),
      }))
        console.log(line)
    } else throw new Error(HELP)
  } else if (command === 'semantic') {
    if (verb === 'configure') console.log(await configureEmbeddings(rest.join(' ')))
    else if (verb === 'build') {
      await scanArchive()
      const done = await buildIndex((progress) => {
        if (process.stderr.isTTY) process.stderr.write(`\r${progress.done}/${progress.total}`)
      })
      console.log(`\nIndexed ${done.total - done.failed} sessions${done.failed ? `, ${done.failed} could not be read` : ''}`)
    } else if (verb === 'search' && rest.length) {
      const mode = flag('mode') as SearchMode | undefined
      if (mode && !['words', 'meaning', 'hybrid'].includes(mode)) throw new Error('--mode takes words, meaning or hybrid.')
      const extra = [flag('project') ? `project:${flag('project')}` : '', flag('since') ? `since:${flag('since')}` : ''].filter(Boolean)
      const hits = (await searchSessions([...rest, ...extra].join(' '), { mode, sort: flag('sort') === 'recency' ? 'recency' : undefined })).slice(
        0,
        Number(flag('limit') || 10),
      )
      const records = (await readArchive()).records
      // --context N: the N messages either side of each hit, secrets redacted.
      const around = Math.max(0, Math.min(20, Number(flag('context') || 0)))
      const context = async (hit: (typeof hits)[number]) => {
        const record = records[hit.key]
        if (!around || !record || !hit.uuid) return []
        const messages = await listViewSessionMessages(record.sessionId, { offset: 0, limit: 5000 }, record.provider, record.providerInstanceId).catch(() => [])
        const at = messages.findIndex((message) => message.uuid === hit.uuid)
        return at < 0
          ? []
          : messages.slice(Math.max(0, at - around), at + around + 1).flatMap((message) => {
              const text = redactText(textOfMessage(message)).text.replace(/\s+/g, ' ').slice(0, 300)
              return text ? [{ uuid: message.uuid, role: message.type, text, hit: message.uuid === hit.uuid }] : []
            })
      }
      if (has('json'))
        print(await Promise.all(hits.map(async (hit) => ({ ...hit, title: records[hit.key]?.title, ...(around ? { context: await context(hit) } : {}) }))))
      else
        for (const hit of hits) {
          console.log(`${hit.score.toFixed(2)}  ${records[hit.key]?.title || hit.key}\n      ${hit.text.replace(/\s+/g, ' ').slice(0, 160)}`)
          for (const line of await context(hit)) console.log(`      ${line.hit ? '▸' : ' '} ${line.role}: ${line.text.slice(0, 160)}`)
        }
    } else throw new Error(HELP)
  } else if (command === 'trash') {
    const trash = await readTrash()
    if (!verb || verb === 'list') {
      if (has('json')) print(trash)
      else for (const [id, entry] of Object.entries(trash)) console.log(`${id}  ${entry.title}`)
    } else if (verb === 'restore' && rest[0]) {
      await removeFromTrash([rest[0]])
      console.log('Restored')
    } else if (verb === 'empty') {
      if (!has('yes')) throw new Error(`This permanently deletes ${Object.keys(trash).length} sessions. Add --yes.`)
      const result = await deleteTrashed(Object.keys(trash))
      console.log(`Deleted ${result.deleted}`)
      for (const line of result.failed) console.error(`Not deleted: ${line}`)
    } else throw new Error(HELP)
  } else if (command === 'prune') {
    const max = flag('max-messages')
    const filter: PruneFilter = {
      agent: flag('agent'),
      project: flag('project'),
      before: flag('before'),
      firstMessage: flag('first-message'),
      maxMessages: max === undefined ? undefined : Number(max),
    }
    if (filter.maxMessages !== undefined && !Number.isFinite(filter.maxMessages)) throw new Error('--max-messages takes a number.')
    await scanArchive()
    const trash = await readTrash()
    const matches = pruneMatches(Object.values((await readArchive()).records), filter).filter((record) => !trash[record.key])
    for (const record of matches) console.log(`${record.provider}  ${record.sessionId}  ${record.title.slice(0, 70)}`)
    if (!has('yes')) console.log(`${matches.length} sessions match. Add --yes to move them to the trash.`)
    else {
      await addToTrash(matches.map(trashedFrom))
      console.log(`Moved ${matches.length} sessions to the trash.`)
    }
  } else if (command === 'projects') {
    if (verb === 'map' && rest.length > 1) {
      await mapProject(rest[0], rest.slice(1).join(' '))
      console.log('Rule added')
    } else if (verb === 'unmap' && rest[0]) console.log((await unmapProject(rest[0])) ? 'Rule removed' : 'No rule for that folder')
    else if (!verb || verb === 'list') {
      await scanArchive()
      const projects = await projectInventory()
      if (has('json')) print({ projects, rules: await readProjectRules() })
      else {
        for (const entry of projects) console.log(`${String(entry.sessions).padStart(5)}  ${entry.name}  ${entry.folders.join(', ')}`)
        for (const rule of await readProjectRules()) console.log(`rule   ${rule.prefix} -> ${rule.project}`)
      }
    } else throw new Error(HELP)
  } else if (command === 'recall') {
    const project = flag('project')
    if (verb === 'extract' && rest[0]) {
      const provider = flag('provider') || 'claude'
      if (!isAgentProvider(provider)) throw new Error('Unknown provider.')
      console.log(await recall.act({ panel: 'session-recall', action: 'extract', session: { provider, sessionId: rest[0] } }))
    } else if ((verb === 'accept' || verb === 'delete') && rest[0]) console.log(await recall.act({ panel: 'session-recall', action: verb, id: rest[0] }))
    else if (verb === 'brief') console.log(recallBrief(await readEntries(), project, rest.join(' ')) || 'Nothing accepted yet.')
    else for (const entry of await readEntries()) console.log(`${entry.id}  ${entry.status.padEnd(9)} ${entry.kind.padEnd(11)} ${entry.text}`)
  } else if (command === 'images') {
    if (verb === 'scan') {
      await scanArchive()
      const done = await scanImages((at, total) => {
        if (process.stderr.isTTY) process.stderr.write(`\r${at}/${total}`)
      })
      console.log(`Read ${done.images} images in ${done.sessions} sessions`)
    } else if (verb === 'search' && rest.length) {
      const found = await imageSearch.read({ panel: 'image-search', query: rest.join(' ') })
      for (const row of found.rows) console.log(`${row.ref?.provider}  ${row.ref?.sessionId}  ${row.detail}`)
    } else throw new Error(HELP)
  } else if (command === 'usage-import') {
    const key = process.env.CURSOR_ADMIN_API_KEY
    if (verb === 'grok' && rest[0]) {
      const done = await importXaiCsv(rest[0])
      console.log(`${done.added} new of ${done.total} usage lines`)
    } else if (verb === 'cursor') {
      if (!key) throw new Error('Set CURSOR_ADMIN_API_KEY to a Cursor team admin key.')
      const days = Number(flag('days') || 30)
      if (!(days > 0 && days <= 365)) throw new Error('--days takes 1 to 365.')
      const done = await importCursorUsage({ key, days, email: flag('email'), base: process.env.CURSOR_API_URL })
      console.log(`${done.added} new of ${done.total} usage events`)
    } else throw new Error(HELP)
  } else if (command === 'sync') {
    if (verb === 'dump') {
      await scanArchive()
      process.stdout.write(JSON.stringify(await dumpRecords()), () => process.exit(0))
      return new Promise<void>(() => {})
    }
    if (verb === 'pull' && rest[0]) {
      console.log(`Read ${await pullMachine(rest[0])} sessions from ${rest[0]}`)
      return
    }
    if (verb === 'configure' && rest[0]) {
      console.log(await configureSync(rest[0]))
      await scanArchive()
      console.log(`Published ${await publishRecords()} sessions`)
    } else if (verb === 'publish') {
      await scanArchive()
      console.log(`Published ${await publishRecords()} sessions`)
    } else
      for (const machine of await readOtherMachines())
        console.log(`${machine.machine}  ${machine.records.length} sessions  ${new Date(machine.at).toISOString()}`)
  } else if (command === 'replica') {
    if (!['postgres', 'clickhouse'].includes(verb) || !rest[0]) throw new Error(HELP)
    await scanArchive()
    const records = Object.values((await readArchive()).records)
    if (has('records') && verb !== 'postgres') throw new Error('--records is for postgres.')
    await (has('records') ? pushPostgresRecords : verb === 'postgres' ? pushPostgres : pushClickHouse)(rest[0], records)
    console.log(`Pushed ${records.length} sessions`)
    if (has('transcripts')) {
      if (verb !== 'postgres') throw new Error('--transcripts is for postgres.')
      const { listViewSessionMessages } = await import('../lib/sessionReads')
      const trash = await readTrash()
      let batch: SharedChat[] = []
      let sent = 0
      const flush = async () => {
        if (batch.length) await pushPostgresTranscripts(rest[0], batch)
        sent += batch.length
        batch = []
      }
      for (const record of records) {
        if (trash[record.key]) continue
        const messages = await listViewSessionMessages(record.sessionId, { offset: 0, limit: 10_000 }, record.provider, record.providerInstanceId).catch(
          () => [],
        )
        const chat = sharedChat(record, messages)
        if (chat.messages.length) batch.push(chat)
        if (batch.length >= 25) await flush()
      }
      await flush()
      console.log(`Pushed ${sent} transcripts`)
    }
  } else if (command === 'raw') {
    if (!['export', 'upload'].includes(verb) || !rest[0] || (verb === 'upload' && !rest[1])) throw new Error(HELP)
    const session = await readRawSession(rest[0], { reveal: has('reveal') })
    if (verb === 'upload') {
      await uploadRawSession(session, rest[1], process.env.BRUMBY_RAW_TOKEN)
      console.log(`Uploaded ${session.sessionId} (${session.redacted} strings redacted)`)
    } else if (flag('out')) {
      await writeFile(flag('out')!, JSON.stringify(session), { mode: 0o600 })
      console.log(`Wrote ${flag('out')}`)
    } else process.stdout.write(`${JSON.stringify(session)}\n`, () => process.exit(0))
    if (verb === 'export' && !flag('out')) return new Promise<void>(() => {})
  } else if (command === 'find') {
    const words = [verb, ...rest].filter((word) => word && word !== '--json').join(' ')
    const found = (await findSessions(words)).map(({ record, status, labels }) => ({
      sessionId: record.sessionId,
      provider: record.provider,
      title: record.title,
      prompts: record.prompts,
      status,
      labels,
    }))
    if (has('json')) console.log(JSON.stringify(found))
    else console.log(found.map((row) => `${row.sessionId}  ${row.provider}  ${row.status}  ${row.title}`).join('\n') || `No sessions. Filters: ${FILTER_HELP}`)
  } else if (command === 'db') {
    const files = await databaseFiles()
    if (!verb || verb === 'stats') for (const file of files) console.log(`${(file.bytes / 1048576).toFixed(1).padStart(8)} MB  ${file.path}`)
    else if (verb === 'check') for (const file of files) console.log(`${await checkDatabase(file.path)}  ${file.path}`)
    else if (verb === 'compact') {
      if (!has('yes')) throw new Error(`This rewrites ${files.length} database files. Stop other brumby processes and add --yes.`)
      for (const file of files) {
        try {
          const done = await compactDatabase(file.path)
          console.log(`${((done.before - done.after) / 1048576).toFixed(1).padStart(8)} MB freed  ${file.path}`)
        } catch (error) {
          console.error(`Skipped ${file.path}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    } else throw new Error(HELP)
  } else if (command === 'capture') {
    const provider = flag('provider')
    if (provider !== 'claude' && provider !== 'codex') throw new Error('Capture takes --provider claude or codex.')
    const result = await captureRun(provider, captured, { model: flag('model') })
    const target = flag('result')
    if (target) await writeFile(target, `${JSON.stringify(result)}\n`, { mode: 0o600 })
    else process.stderr.write(`${JSON.stringify(result)}\n`)
    process.exit(result.exitCode)
  } else throw new Error(HELP)
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  },
)
