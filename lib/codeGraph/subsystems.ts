// Subsystems, paths and change reach: what Graphify adds over a plain symbol graph, computed locally with no model.
// A subsystem is a community of files that call each other far more than they call anything else.
import { execFile } from 'node:child_process'
import { impactOf, readyCodeGraph, resolveSymbol, unreadableFiles } from './index'
import { isTestPath } from './paths'
import type { CodeGraphStore } from './store'
import type { GraphNode } from './types'

export type Subsystem = {
  id: number
  label: string
  files: string[]
  symbols: number
  /** Share of the links touching these files that stay inside them (0-1). Low means it is not really separate. */
  cohesion: number
  top: Array<{ qname: string; dependents: number }>
}

const MIN_FILES = 3
const ROUNDS = 12
const cache = new WeakMap<CodeGraphStore, { key: string; value: Subsystem[] }>()

/** The directory most of the files share, deep enough to mean something. */
function labelFor(files: readonly string[]): string {
  const tally = (depth: number) => {
    const counts = new Map<string, number>()
    for (const file of files) {
      const dir = file.split('/').slice(0, -1).slice(0, depth).join('/')
      counts.set(dir, (counts.get(dir) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]!
  }
  for (const depth of [3, 2, 1]) {
    const [dir, count] = tally(depth)
    if (dir && count >= files.length * 0.6) return `${dir}/`
  }
  return tally(1)[0] ? `${tally(1)[0]}/ +` : '(root)'
}

export function subsystemsOf(store: CodeGraphStore): Subsystem[] {
  const counts = store.counts()
  const key = `${counts.files}:${counts.symbols}:${counts.edges}`
  const held = cache.get(store)
  if (held?.key === key) return held.value

  const weights = new Map<string, Map<string, number>>()
  const bump = (a: string, b: string, weight: number) => {
    const row = weights.get(a) ?? new Map<string, number>()
    row.set(b, (row.get(b) ?? 0) + weight)
    weights.set(a, row)
  }
  for (const link of store.fileLinks()) {
    if (isTestPath(link.a) || isTestPath(link.b)) continue
    bump(link.a, link.b, link.weight)
    bump(link.b, link.a, link.weight)
  }
  const files = [...weights.keys()].sort()
  const label = new Map(files.map((file) => [file, file]))
  // Label propagation, in a fixed order with fixed tie-breaks so the same index gives the same subsystems.
  for (let round = 0; round < ROUNDS; round++) {
    let moved = false
    for (const file of files) {
      const votes = new Map<string, number>()
      for (const [other, weight] of weights.get(file)!) votes.set(label.get(other)!, (votes.get(label.get(other)!) ?? 0) + weight)
      const best = [...votes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]
      if (best && best[0] !== label.get(file) && best[1] > (votes.get(label.get(file)!) ?? 0)) {
        label.set(file, best[0])
        moved = true
      }
    }
    if (!moved) break
  }
  const members = () => {
    const groups = new Map<string, string[]>()
    for (const file of files) groups.set(label.get(file)!, [...(groups.get(label.get(file)!) ?? []), file])
    return groups
  }
  // A community of one or two files is a fragment: fold it into the neighbour it talks to most.
  for (const [group, list] of members()) {
    if (list.length >= MIN_FILES) continue
    const votes = new Map<string, number>()
    for (const file of list)
      for (const [other, weight] of weights.get(file)!) {
        const target = label.get(other)!
        if (target !== group) votes.set(target, (votes.get(target) ?? 0) + weight)
      }
    const best = [...votes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]
    if (best) for (const file of list) label.set(file, best[0])
  }

  const symbolCounts = store.symbolsByFile()
  const hot = new Map<string, Array<{ qname: string; dependents: number }>>()
  for (const spot of store.hotSpots(600)) hot.set(spot.node.path, [...(hot.get(spot.node.path) ?? []), { qname: spot.node.qname, dependents: spot.dependents }])
  const result: Subsystem[] = []
  for (const [, list] of members()) {
    if (list.length < MIN_FILES) continue
    const inside = new Set(list)
    let internal = 0,
      total = 0
    for (const file of list)
      for (const [other, weight] of weights.get(file)!) {
        total += weight
        if (inside.has(other)) internal += weight
      }
    result.push({
      id: 0,
      label: labelFor(list),
      files: list,
      symbols: list.reduce((sum, file) => sum + (symbolCounts.get(file) ?? 0), 0),
      cohesion: total ? internal / total : 1,
      top: list
        .flatMap((file) => hot.get(file) ?? [])
        .sort((a, b) => b.dependents - a.dependents)
        .slice(0, 3),
    })
  }
  // Two communities in one directory would read alike: the core symbol is what tells them apart.
  const named = new Map<string, number>()
  for (const entry of result) named.set(entry.label, (named.get(entry.label) ?? 0) + 1)
  for (const entry of result) if (named.get(entry.label)! > 1 && entry.top[0]) entry.label = `${entry.label.replace(/ \+$/, '')} · around ${entry.top[0].qname}`
  result
    .sort((a, b) => b.files.length - a.files.length || a.label.localeCompare(b.label))
    .forEach((entry, index) => {
      entry.id = index + 1
    })
  cache.set(store, { key, value: result })
  return result
}

export async function subsystemsReport(cwd: string): Promise<string> {
  const { store } = await readyCodeGraph(cwd)
  const list = subsystemsOf(store)
  if (!list.length) return 'No subsystems found: the graph has too few scope-resolved links between files.'
  const major = list.filter((entry) => entry.files.length >= 6)
  const lines = [
    `${major.length} subsystems of 6+ files (${list.length - major.length} smaller groups left out) — files that call each other far more than anything else; tests excluded`,
  ]
  for (const entry of major.slice(0, 20)) {
    lines.push(
      `\n${entry.id}. ${entry.label}  ${entry.files.length} files · ${entry.symbols} symbols · ${Math.round(entry.cohesion * 100)}% of its links stay inside`,
    )
    if (entry.top.length) lines.push(`   core: ${entry.top.map((top) => `${top.qname} (${top.dependents})`).join(', ')}`)
  }
  if (major.length > 20) lines.push(`\n… ${major.length - 20} more`)
  return lines.join('\n')
}

const KINDS = ['calls', 'extends', 'implements'] as const

/** The shortest chain of links between two symbols, in either direction. Reports the weakest link on it. */
export async function pathReport(cwd: string, from: string, to: string): Promise<string> {
  const { store } = await readyCodeGraph(cwd)
  const start = resolveSymbol(store, from).filter((node) => node.kind !== 'file'),
    goal = resolveSymbol(store, to).filter((node) => node.kind !== 'file')
  if (!start.length) return `No symbol "${from}". Use code_graph_search to find the exact name.`
  if (!goal.length) return `No symbol "${to}". Use code_graph_search to find the exact name.`
  const goals = new Set(goal.map((node) => node.id))
  const came = new Map<string, { prev: string; label: string; heuristic: boolean }>()
  let frontier = start.map((node) => node.id)
  const seen = new Set(frontier)
  let found: string | null = frontier.find((id) => goals.has(id)) ?? null
  for (let depth = 0; depth < 6 && !found && frontier.length; depth++) {
    const next: string[] = []
    for (const id of frontier) {
      const steps = [
        ...store.edgesFrom(id, [...KINDS]).map((edge) => ({ other: edge.toId, label: edge.kind === 'calls' ? 'calls' : edge.kind, heuristic: edge.heuristic })),
        ...store.edgesTo(id, [...KINDS]).map((edge) => ({
          other: edge.fromId,
          label: edge.kind === 'calls' ? 'is called by' : `is ${edge.kind === 'extends' ? 'extended' : 'implemented'} by`,
          heuristic: edge.heuristic,
        })),
      ]
      // Scope-resolved links first, so a name-only guess is only used when nothing better reaches.
      for (const step of steps.sort((a, b) => Number(a.heuristic) - Number(b.heuristic))) {
        if (seen.has(step.other)) continue
        seen.add(step.other)
        came.set(step.other, { prev: id, label: step.label, heuristic: step.heuristic })
        next.push(step.other)
        if (goals.has(step.other)) {
          found = step.other
          break
        }
      }
      if (found) break
    }
    frontier = next
  }
  if (!found)
    return `No chain of up to 6 calls, extends or implements links joins ${from} and ${to}. ${unreadableFiles(store).length ? 'Some files could not be indexed, so a chain through them would be missed.' : ''}`.trim()
  const chain: Array<{ node: GraphNode; via: string; heuristic: boolean }> = []
  for (let id: string | undefined = found; id; id = came.get(id)?.prev) {
    const node = store.node(id)
    if (!node) break
    const step = came.get(id)
    chain.unshift({ node, via: step?.label ?? '', heuristic: step?.heuristic ?? false })
  }
  const weakest = chain.some((entry) => entry.heuristic) ? 'name-only (~) — at least one link is a guess' : 'scope-resolved'
  return [
    `${chain.length - 1} hops · weakest link: ${weakest}`,
    ...chain.map(
      (entry, index) =>
        `${index ? `  ${entry.heuristic ? '~' : ' '} ${entry.via}\n` : ''}${entry.node.qname} [${entry.node.kind}] ${entry.node.path}:${entry.node.line}`,
    ),
  ].join('\n')
}

const git = (cwd: string, args: string[]) =>
  new Promise<string>((resolve, reject) => {
    execFile('git', args, { cwd, maxBuffer: 16 * 1024 * 1024, timeout: 30_000 }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
  })
const REF = /^[A-Za-z0-9_][\w./~^@{}-]{0,99}$/

/** The symbols touched by the current diff, and what each can reach: where to look, and which tests to run. */
export async function changesReport(cwd: string, base = 'HEAD'): Promise<string> {
  if (!REF.test(base)) return `"${base.slice(0, 40)}" is not a usable git ref.`
  const { root, store } = await readyCodeGraph(cwd)
  let diff = ''
  try {
    diff = await git(root, ['diff', '--unified=0', '--no-color', '--no-ext-diff', base, '--'])
  } catch (error) {
    return `git diff ${base} failed: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`
  }
  const ranges = new Map<string, Array<[number, number]>>()
  let file = ''
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      file = line.startsWith('+++ b/') ? line.slice(6) : ''
      continue
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line)
    if (hunk && file) {
      const start = Number(hunk[1]),
        length = hunk[2] === undefined ? 1 : Number(hunk[2])
      ranges.set(file, [...(ranges.get(file) ?? []), [start, start + Math.max(length, 1) - 1]])
    }
  }
  if (!ranges.size) return `No changes against ${base}.`
  const touched: GraphNode[] = []
  for (const [path, spans] of ranges) {
    for (const node of store.nodesInFile(path)) if (node.kind !== 'file' && spans.some(([a, b]) => node.line <= b && node.endLine >= a)) touched.push(node)
  }
  // Only the innermost symbol of a change: a class holding the edited method is not itself the change.
  const innermost = touched.filter(
    (node) =>
      !touched.some(
        (other) =>
          other.id !== node.id &&
          other.path === node.path &&
          other.line >= node.line &&
          other.endLine <= node.endLine &&
          (other.line > node.line || other.endLine < node.endLine),
      ),
  )
  const unindexed = [...ranges.keys()].filter((path) => !store.nodesInFile(path).length)
  const reach = new Map<string, { node: GraphNode; depth: number; heuristic: boolean }>()
  for (const node of innermost.slice(0, 40))
    for (const entry of impactOf(store, node.qname, { depth: 2, limit: 150 }).affected)
      if (!reach.has(entry.node.id) || reach.get(entry.node.id)!.depth > entry.depth) reach.set(entry.node.id, entry)
  const changedIds = new Set(innermost.map((node) => node.id))
  const everything = [...reach.values()].filter((entry) => !changedIds.has(entry.node.id))
  const guesses = everything.filter((entry) => entry.heuristic).length
  const affected = everything.filter((entry) => !entry.heuristic)
  const production = affected.filter((entry) => !isTestPath(entry.node.path)),
    tests = affected.filter((entry) => isTestPath(entry.node.path))
  const byFile = (entries: typeof affected) =>
    [
      ...entries.reduce((map, entry) => map.set(entry.node.path, [...(map.get(entry.node.path) ?? []), entry]), new Map<string, typeof affected>()).entries(),
    ].sort((a, b) => b[1].length - a[1].length)
  const lines = [`${ranges.size} files changed against ${base}, ${innermost.length} symbols touched${innermost.length > 40 ? ' (first 40 analysed)' : ''}`]
  for (const node of innermost.slice(0, 15)) lines.push(`  ${node.qname} [${node.kind}] ${node.path}:${node.line}`)
  if (innermost.length > 15) lines.push(`  … ${innermost.length - 15} more`)
  lines.push(`\nReaches ${production.length} other product symbols in ${byFile(production).length} files (2 hops)`)
  for (const [path, entries] of byFile(production).slice(0, 15))
    lines.push(
      `  ${path}  ×${entries.length}  ${entries
        .slice(0, 3)
        .map((entry) => `${entry.heuristic ? '~' : ''}${entry.node.qname}`)
        .join(', ')}`,
    )
  lines.push(
    `\nTests that reach it: ${
      tests.length
        ? `${byFile(tests).length} files — ${byFile(tests)
            .slice(0, 8)
            .map(([path]) => path)
            .join(', ')}`
        : 'none found'
    }`,
  )
  if (unindexed.length) lines.push(`\nNot in the graph (new, unsupported or unparsed): ${unindexed.slice(0, 6).join(', ')}${unindexed.length > 6 ? ', …' : ''}`)
  if (guesses) lines.push(`${guesses} more symbols are reachable only through name-only links and are left out.`)
  return lines.join('\n')
}
