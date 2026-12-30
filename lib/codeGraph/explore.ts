// `explore`: the one tool an agent needs first. A question or a few names in; the matching symbols'
// source, who calls them, what they call and how far a change reaches out — inside a character budget,
// because a tool result is read by a model and its size is a correctness property.
import { calleesOf, callersOf, impactOf, readExcerpt, readyCodeGraph, searchSymbols, unreadableFiles } from './index'
import type { GraphNode } from './types'

export const EXPLORE_DEFAULT_BUDGET = 12_000
const EXCERPT_LINES = 40
const NEIGHBOURS_SHOWN = 6

const label = (node: GraphNode) => (node.kind === 'file' ? node.path : `${node.qname} (${node.path}:${node.line})`)
const mark = (heuristic: boolean) => (heuristic ? '~' : '')

export type ExploreOptions = { budget?: number; limit?: number; sync?: 'never' | 'if-stale' | 'always' }

export async function exploreCodeGraph(cwd: string, query: string, options: ExploreOptions = {}): Promise<string> {
  const { root, store, indexed } = await readyCodeGraph(cwd, { sync: options.sync })
  if (!indexed) return 'The code graph has no index for this checkout yet. Run a sync first.'
  const budget = Math.max(1_000, options.budget ?? EXPLORE_DEFAULT_BUDGET)
  const hits = searchSymbols(store, query, { limit: options.limit ?? 6 })
  if (!hits.length) return `No symbol matches "${query.slice(0, 80)}". Try a class, function or method name.`

  const unreadable = unreadableFiles(store)
  const sections: string[] = []
  let used = 0,
    omitted = 0
  for (const [position, { node }] of hits.entries()) {
    const callers = callersOf(store, node.qname, 50),
      callees = calleesOf(store, node.qname, 50)
    const impact = impactOf(store, node.qname, { depth: 2, limit: 200 })
    const list = (rows: typeof callers.rows) =>
      rows
        .slice(0, NEIGHBOURS_SHOWN)
        .map((row) => `${mark(row.heuristic)}${row.node.kind === 'file' ? row.node.path : row.node.qname}`)
        .join(', ')
    const lines = [
      `## ${label(node)} — ${node.kind}`,
      node.signature && node.kind !== 'file' ? `\`${node.signature}\`` : '',
      node.kind === 'file' ? '' : await readExcerpt(root, node, EXCERPT_LINES),
      callers.total
        ? `called by (${callers.total}): ${list(callers.rows)}${callers.total > NEIGHBOURS_SHOWN ? ` +${callers.total - NEIGHBOURS_SHOWN} more` : ''}`
        : 'called by: nothing found in indexed files',
      callees.total
        ? `calls (${callees.total}): ${list(callees.rows)}${callees.total > NEIGHBOURS_SHOWN ? ` +${callees.total - NEIGHBOURS_SHOWN} more` : ''}`
        : '',
      `blast radius (2 hops): ${impact.affected.length}${impact.truncated ? '+' : ''} symbols${impact.heuristicHops ? `, ${impact.heuristicHops} via name-only matches` : ''}`,
    ].filter(Boolean)
    const text = lines.join('\n')
    if (used + text.length > budget && sections.length) {
      omitted = hits.length - position
      break
    }
    sections.push(text.length > budget ? `${text.slice(0, budget)}\n… truncated` : text)
    used += text.length
  }
  const footer = [
    omitted ? `${omitted} more matching symbols omitted to stay within ${budget} characters; ask for one by name.` : '',
    '~ marks a link found by name only, not by scope.',
    unreadable.length
      ? `${unreadable.length} files could not be indexed (${unreadable.slice(0, 3).join(', ')}${unreadable.length > 3 ? ', …' : ''}); callers inside them are unknown, not absent.`
      : '',
  ].filter(Boolean)
  return `${sections.join('\n\n')}\n\n${footer.join('\n')}`
}
