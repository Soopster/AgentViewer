// What an agent reads back from the Code Graph. Every result is bounded: a tool result is read by a model,
// and an unbounded one is a context-window bug that only shows up on a large repository.
import { exploreCodeGraph } from './explore'
import {
  calleesOf,
  callersOf,
  codeGraphStatus,
  impactOf,
  readExcerpt,
  readyCodeGraph,
  resolveSymbol,
  searchSymbols,
  unreadableFiles,
  type CallRow,
} from './index'
import { isTestPath } from './paths'
import { changesReport, pathReport, subsystemsReport } from './subsystems'
import type { GraphNode } from './types'

export const TOOL_RESULT_MAX_CHARS = 14_000
const LIST_LIMIT = 40
const OUTLINE_LIMIT = 150
const DISAMBIGUATION_SHOWN = 15

export const bound = (text: string, max = TOOL_RESULT_MAX_CHARS) =>
  text.length <= max ? text : `${text.slice(0, max)}\n… truncated at ${max} characters; narrow the query.`

const where = (node: GraphNode) => `${node.path}:${node.line}`
const describe = (node: GraphNode) => (node.kind === 'file' ? node.path : `${node.qname} [${node.kind}] ${where(node)}`)
const mark = (heuristic: boolean) => (heuristic ? '~' : ' ')
const LEGEND = '~ = linked by name only, not by scope.'

function unknownNote(paths: readonly string[]): string {
  return paths.length
    ? `Note: ${paths.length} files could not be indexed (${paths.slice(0, 3).join(', ')}${paths.length > 3 ? ', …' : ''}); anything inside them is unknown, not absent.`
    : ''
}

/** What a symbol is called when two can share a name: a C# partial type is one symbol, two TypeScript functions are two. */
const identityOf = (node: GraphNode) => (node.path.endsWith('.cs') ? node.qname : `${node.path}#${node.qname}`)

/** One symbol, or why there is not exactly one. */
async function pick(cwd: string, symbol: string, sync: 'if-stale' | 'never' = 'if-stale') {
  const { root, store } = await readyCodeGraph(cwd, { sync })
  const nodes = resolveSymbol(store, symbol)
  const identities = [...new Set(nodes.map(identityOf))]
  if (!nodes.length) return { root, store, nodes, problem: `No symbol "${symbol}" in the code graph. Use code_graph_search to find the exact name.` }
  if (identities.length > 1) {
    const shown = identities
      .slice(0, DISAMBIGUATION_SHOWN)
      .map((name) => `- ${name} (${[...new Set(nodes.filter((node) => identityOf(node) === name).map((node) => node.kind))].join('/')})`)
    return {
      root,
      store,
      nodes,
      problem: `"${symbol}" matches ${identities.length} symbols; call again with one of these:\n${shown.join('\n')}${identities.length > DISAMBIGUATION_SHOWN ? '\n- …' : ''}`,
    }
  }
  return { root, store, nodes, problem: '' }
}

function listRows(rows: readonly CallRow[], total: number, limit: number): string[] {
  const lines = rows.slice(0, limit).map((row) => `${mark(row.heuristic)} ${describe(row.node)} (line ${row.line})`)
  if (total > lines.length) lines.push(`… and ${total - lines.length} more`)
  return lines
}

export async function nodeReport(cwd: string, symbol: string): Promise<string> {
  const { root, store, nodes, problem } = await pick(cwd, symbol)
  if (problem) return problem
  if (nodes[0].kind === 'file') {
    const inFile = store.nodesInFile(nodes[0].path).filter((node) => node.kind !== 'file')
    const lines = inFile
      .slice(0, OUTLINE_LIMIT)
      .map((node) => `${String(node.line).padStart(5)}  ${node.kind.padEnd(11)} ${node.qname}  ${node.signature === node.name ? '' : node.signature}`.trimEnd())
    return bound(
      `${nodes[0].path} — ${inFile.length} symbols\n${lines.join('\n')}${inFile.length > OUTLINE_LIMIT ? `\n… ${inFile.length - OUTLINE_LIMIT} more` : ''}`,
    )
  }
  const sections: string[] = []
  for (const node of nodes.slice(0, 4)) {
    const members = store.membersOf(node.qname).filter((member) => member.path === node.path)
    const excerpt = await readExcerpt(root, node, 60)
    const callers = callersOf(store, node.qname, 0),
      callees = calleesOf(store, node.qname, 0)
    const callerFiles = store.filesUsing(node.id)
    sections.push(
      [
        `${node.qname} [${node.kind}]`,
        `${where(node)}${node.exported ? ' · exported' : ''}${isTestPath(node.path) ? ' · test code' : ''}`,
        `used by ${callers.total}${callerFiles ? ` (${callerFiles} files)` : ''} · calls ${callees.total}  —  c callers · l callees · i what a change reaches`,
        excerpt ? '' : node.signature,
        excerpt,
        members.length
          ? `\nmembers: ${members
              .slice(0, 25)
              .map((member) => member.name)
              .join(', ')}${members.length > 25 ? ', …' : ''}`
          : '',
      ]
        .filter((part) => part !== undefined && !(part === '' && false))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n'),
    )
  }
  if (nodes.length > 4) sections.push(`(${nodes.length - 4} more declarations of ${nodes[0].qname}, e.g. other parts of a partial type)`)
  return bound(sections.join('\n\n'))
}

export async function searchReport(cwd: string, query: string, kind?: string): Promise<string> {
  const { store } = await readyCodeGraph(cwd)
  const hits = searchSymbols(store, query, { kind, limit: LIST_LIMIT })
  if (!hits.length) return `No symbol matches "${query.slice(0, 80)}".`
  return bound(hits.map(({ node }) => `${describe(node)}${node.signature && node.signature !== node.name ? `  ${node.signature}` : ''}`).join('\n'))
}

async function neighbours(cwd: string, symbol: string, direction: 'callers' | 'callees'): Promise<string> {
  const { store, problem } = await pick(cwd, symbol)
  if (problem) return problem
  const { targets, rows, total } = (direction === 'callers' ? callersOf : calleesOf)(store, symbol, LIST_LIMIT)
  const heading = `${direction === 'callers' ? 'Callers' : 'Callees'} of ${targets[0].qname} (${total})`
  if (!total) return `${heading}\nNone found in indexed files.${direction === 'callers' ? ` ${unknownNote(unreadableFiles(store))}` : ''}`.trim()
  return bound([heading, ...listRows(rows, total, LIST_LIMIT), LEGEND, unknownNote(unreadableFiles(store))].filter(Boolean).join('\n'))
}
export const callersReport = (cwd: string, symbol: string) => neighbours(cwd, symbol, 'callers')
export const calleesReport = (cwd: string, symbol: string) => neighbours(cwd, symbol, 'callees')

export async function impactReport(cwd: string, symbol: string, depth?: number): Promise<string> {
  const { store, problem } = await pick(cwd, symbol)
  if (problem) return problem
  const result = impactOf(store, symbol, { depth, limit: 200 })
  const name = resolveSymbol(store, symbol)[0].qname
  if (!result.affected.length) return `Nothing found depends on ${name}. ${unknownNote(result.unknownFiles)}`.trim()
  const production = result.affected.filter((entry) => !isTestPath(entry.node.path)),
    tests = result.affected.filter((entry) => isTestPath(entry.node.path))
  const byFile = (entries: typeof production) => {
    const files = new Map<string, typeof production>()
    for (const entry of entries) files.set(entry.node.path, [...(files.get(entry.node.path) ?? []), entry])
    return [...files.entries()].sort((a, b) => Math.min(...a[1].map((e) => e.depth)) - Math.min(...b[1].map((e) => e.depth)) || b[1].length - a[1].length)
  }
  const out = [
    `Changing ${name} can reach ${result.affected.length}${result.truncated ? '+' : ''} symbols (${result.heuristicHops} only through name-only links)`,
  ]
  const prodFiles = byFile(production)
  out.push(`\nProduct code: ${production.length} symbols in ${prodFiles.length} files${production.length ? ' (nearest first; hop 1 = direct callers)' : ''}`)
  for (const [path, entries] of prodFiles.slice(0, 25)) {
    const hop = Math.min(...entries.map((entry) => entry.depth))
    const names = entries
      .slice(0, 4)
      .map((entry) => `${mark(entry.heuristic).trim()}${entry.node.qname}`)
      .join(', ')
    out.push(`  hop ${hop}  ${path}  ×${entries.length}  ${names}${entries.length > 4 ? `, +${entries.length - 4}` : ''}`)
  }
  if (prodFiles.length > 25) out.push(`  … ${prodFiles.length - 25} more files`)
  const testFiles = byFile(tests)
  if (tests.length)
    out.push(
      `\nTests: ${tests.length} symbols in ${testFiles.length} files${
        testFiles.length
          ? ` — e.g. ${testFiles
              .slice(0, 3)
              .map(([path]) => path.split('/').pop())
              .join(', ')}`
          : ''
      }`,
    )
  out.push(LEGEND, unknownNote(result.unknownFiles))
  if (result.truncated) out.push('Stopped at 200 symbols.')
  return bound(out.filter(Boolean).join('\n'))
}

export async function statusReport(cwd: string): Promise<string> {
  const status = await codeGraphStatus(cwd, { sync: 'if-stale' })
  if (!status.indexed) return `No code graph index for ${status.root} yet.`
  const languages = Object.entries(status.languages)
    .map(([name, count]) => `${name} ${count}`)
    .join(', ')
  const lines = [
    `Code graph for ${status.root}`,
    `${status.files} files (${languages}), ${status.symbols} symbols, ${status.edges} links (${status.heuristicEdges} by name only)`,
    status.indexedAt ? `last full or partial index: ${new Date(status.indexedAt).toISOString()}` : '',
  ]
  if (status.unindexedTotal) {
    lines.push(
      `${status.unindexedTotal} files not cleanly indexed:`,
      ...status.unindexed.map((file) => `- ${file.path}: ${file.status}${file.reason ? ` (${file.reason})` : ''}`),
    )
    if (status.unindexedTotal > status.unindexed.length) lines.push(`- … ${status.unindexedTotal - status.unindexed.length} more`)
  }
  return bound(lines.filter(Boolean).join('\n'))
}

export type CodeGraphToolName = 'explore' | 'node' | 'search' | 'callers' | 'callees' | 'impact' | 'status' | 'path' | 'changes' | 'subsystems'

export async function runCodeGraphTool(name: string, args: Record<string, unknown>, cwd: string): Promise<string> {
  const text = (key: string) => (typeof args[key] === 'string' ? (args[key] as string).trim() : '')
  const need = (key: string) => {
    const value = text(key)
    if (!value) throw new Error(`"${key}" is required`)
    return value
  }
  switch (name) {
    case 'explore':
      return bound(await exploreCodeGraph(cwd, need('query'), { limit: typeof args.limit === 'number' ? args.limit : undefined }))
    case 'node':
      return nodeReport(cwd, need('symbol'))
    case 'search':
      return searchReport(cwd, need('query'), text('kind') || undefined)
    case 'callers':
      return callersReport(cwd, need('symbol'))
    case 'callees':
      return calleesReport(cwd, need('symbol'))
    case 'impact':
      return impactReport(cwd, need('symbol'), typeof args.depth === 'number' ? args.depth : undefined)
    case 'status':
      return statusReport(cwd)
    case 'path':
      return bound(await pathReport(cwd, need('from'), need('to')))
    case 'changes':
      return bound(await changesReport(cwd, text('base') || undefined))
    case 'subsystems':
      return bound(await subsystemsReport(cwd))
    default:
      throw new Error(`Unknown code graph tool "${name}"`)
  }
}
