// `brumby graph <verb>`: the Code Graph from a shell, without a daemon. Prints what an agent would be told.
import { exploreCodeGraph } from '../lib/codeGraph/explore'
import { closeCodeGraphs, codeGraphStatus, syncCodeGraph } from '../lib/codeGraph/index'
import { runCodeGraphTool, statusReport } from '../lib/codeGraph/tools'

const USAGE = `Usage: brumby graph <verb> [options]

  sync [--force]            index or refresh this checkout (changed files only)
  status                    size of the index and files that could not be indexed
  explore <question|names>  source, callers, callees and blast radius for what matches
  search <query> [--kind k] symbols by name
  node <symbol|file>        one symbol's source and members, or a file's outline
  callers <symbol> | callees <symbol> | impact <symbol> [--depth n]
  path <from> <to>         the shortest chain of links between two symbols
  changes [base]           what the current git diff touches and reaches, and which tests reach it
  subsystems               the codebase's natural parts, found from who calls whom

Symbols: Ns.Type.Member, Class.method, a plain name, or src/a.ts#name to pick one of several.
Options: --cwd dir  --json
`

const argv = process.argv.slice(2)
const flags: Record<string, string> = {}
const words: string[] = []
for (let at = 0; at < argv.length; at++) {
  const item = argv[at]!
  if (!item.startsWith('--')) {
    words.push(item)
    continue
  }
  const next = argv[at + 1]
  if (next === undefined || next.startsWith('--')) flags[item.slice(2)] = 'true'
  else {
    flags[item.slice(2)] = next
    at++
  }
}
const [verb, ...rest] = words
const cwd = flags.cwd ?? process.cwd()
const text = rest.join(' ')

async function main() {
  switch (verb) {
    case 'sync': {
      const result = await syncCodeGraph(cwd, { force: flags.force === 'true' })
      console.log(
        flags.json
          ? JSON.stringify(result)
          : `${result.root}: ${result.scanned} files, ${result.parsed} parsed, ${result.removed} removed, ${result.refsResolved} references resolved in ${result.durationMs}ms`,
      )
      return 0
    }
    case 'status':
      console.log(flags.json ? JSON.stringify(await codeGraphStatus(cwd, { sync: 'if-stale' })) : await statusReport(cwd))
      return 0
    case 'explore':
      if (!text) break
      console.log(await exploreCodeGraph(cwd, text))
      return 0
    case 'path': {
      const [from, to] = rest
      if (!from || !to) break
      console.log(await runCodeGraphTool('path', { from, to }, cwd))
      return 0
    }
    case 'changes':
      console.log(await runCodeGraphTool('changes', { base: rest[0] }, cwd))
      return 0
    case 'subsystems':
      console.log(await runCodeGraphTool('subsystems', {}, cwd))
      return 0
    case 'search':
    case 'node':
    case 'callers':
    case 'callees':
    case 'impact': {
      if (!text) break
      const args: Record<string, unknown> = verb === 'search' ? { query: text, kind: flags.kind } : { symbol: text }
      if (verb === 'impact' && flags.depth) args.depth = Number(flags.depth)
      console.log(await runCodeGraphTool(verb, args, cwd))
      return 0
    }
  }
  console.error(USAGE)
  return verb ? 2 : 0
}

main().then(
  (code) => closeCodeGraphs().then(() => process.exit(code)),
  async (error) => {
    console.error(error instanceof Error ? error.message : String(error))
    await closeCodeGraphs().catch(() => undefined)
    process.exit(1)
  },
)
