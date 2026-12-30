// Beads: a dependency-aware issue tracker for agents, native to Brumby and
// modelled on gastownhall/beads. This module is pure (no Node imports): the store,
// the CLI, both renderers and the smokes read the same rules from here.

export const BEAD_TYPES = ['task', 'bug', 'feature', 'epic', 'chore', 'gate'] as const
export type BeadType = (typeof BEAD_TYPES)[number]
export const BEAD_STATUSES = ['open', 'in_progress', 'closed', 'deferred'] as const
export type BeadStatus = (typeof BEAD_STATUSES)[number]
/** Priority 0 (critical) to 4 (backlog), as beads numbers them. */
export const PRIORITY_LABELS = ['critical', 'high', 'medium', 'low', 'backlog'] as const
export const BLOCKING_DEP_TYPES = ['blocks', 'waits-for', 'conditional-blocks'] as const
export const DEP_TYPES = [...BLOCKING_DEP_TYPES, 'related', 'discovered-from', 'duplicates', 'supersedes'] as const
export type DepType = (typeof DEP_TYPES)[number]

/** This issue depends on `on`: for `blocks`, `on` has to close first. */
export type BeadDep = { on: string; type: DepType }
export type BeadComment = { at: number; by: string; text: string }
export type BeadSession = { provider: string; sessionId: string; at: number }
export type BeadGate = {
  kind: 'human' | 'timer' | 'gh:pr'
  /** timer: epoch ms the gate opens. */
  until?: number
  /** gh:pr: the pull request number or URL that has to merge. */
  ref?: string
}
export type BeadEpicRun = { sessionId: string; provider: string; runId: string; at: number }

export type Bead = {
  id: string
  title: string
  description: string
  type: BeadType
  status: BeadStatus
  priority: number
  labels: string[]
  assignee?: string
  /** The session holding the claim. Two agents of one provider share an assignee name. */
  claimedBy?: string
  parent?: string
  deps: BeadDep[]
  comments: BeadComment[]
  sessions: BeadSession[]
  gate?: BeadGate
  createdAt: number
  updatedAt: number
  createdBy: string
  closedAt?: number
  closedBy?: string
  closeReason?: string
  /** Closed without succeeding: a `conditional-blocks` dependent runs only after this. */
  failed?: boolean
  deferUntil?: number
  /** A wisp: temporary working steps that are squashed or burned. */
  ephemeral?: boolean
  formula?: string
  /** An epic handed to a Coordinator team. */
  run?: BeadEpicRun
}

export type BeadEvent = {
  at: number
  id: string
  kind: 'created' | 'claimed' | 'closed' | 'reopened' | 'updated' | 'commented' | 'deferred' | 'removed'
  by: string
  note?: string
}
export type BeadBoard = { version: 1; prefix: string; issues: Bead[]; events: BeadEvent[] }

/** Where an issue stands once dependencies, parents and deferrals are applied. */
export type BeadState = 'ready' | 'blocked' | 'active' | 'closed' | 'deferred' | 'waiting'
export const STATE_GLYPH: Record<BeadState, string> = { ready: '○', blocked: '■', active: '●', closed: '✓', deferred: '‖', waiting: '◆' }
export const STATE_LABEL: Record<BeadState, string> = {
  ready: 'Ready',
  blocked: 'Blocked',
  active: 'In progress',
  closed: 'Done',
  deferred: 'Deferred',
  waiting: 'Gate',
}

export type BeadIndex = {
  byId: Map<string, Bead>
  children: Map<string, Bead[]>
  /** Open reasons an issue cannot start, empty when it can. */
  blockers: Map<string, string[]>
  state: Map<string, BeadState>
  /** Open issues that directly wait on this one. */
  dependents: Map<string, string[]>
}

export function compareBeads(a: Bead, b: Bead): number {
  return a.priority - b.priority || a.createdAt - b.createdAt || a.id.localeCompare(b.id, undefined, { numeric: true })
}

export function gateSatisfied(bead: Bead, now: number): boolean {
  return bead.gate?.kind === 'timer' && bead.gate.until !== undefined && bead.gate.until <= now
}

const isDone = (bead: Bead, now: number) => bead.status === 'closed' || gateSatisfied(bead, now)

export function indexBeads(issues: readonly Bead[], now = Date.now()): BeadIndex {
  const byId = new Map(issues.map((bead) => [bead.id, bead]))
  const children = new Map<string, Bead[]>()
  for (const bead of [...issues].sort(compareBeads)) {
    if (bead.parent && byId.has(bead.parent)) children.set(bead.parent, [...(children.get(bead.parent) ?? []), bead])
  }
  const own = (bead: Bead): string[] =>
    bead.deps.flatMap((dep) => {
      const target = byId.get(dep.on)
      if (!target) return []
      if (dep.type === 'blocks') return isDone(target, now) ? [] : [target.id]
      // waits-for: a fan-in that opens only once every child of the target has closed.
      if (dep.type === 'waits-for')
        return (children.get(target.id) ?? []).filter((child) => child.id !== bead.id && !isDone(child, now)).map((child) => child.id)
      // conditional-blocks: runs only if the blocker failed.
      if (dep.type === 'conditional-blocks') return isDone(target, now) && target.failed ? [] : [target.id]
      return []
    })
  const blockers = new Map<string, string[]>()
  const visiting = new Set<string>()
  // A blocked or deferred parent holds its whole subtree.
  const collect = (bead: Bead): string[] => {
    const known = blockers.get(bead.id)
    if (known) return known
    if (visiting.has(bead.id)) return []
    visiting.add(bead.id)
    const parent = bead.parent ? byId.get(bead.parent) : undefined
    const result = [...new Set([...own(bead), ...(parent ? collect(parent) : [])])]
    visiting.delete(bead.id)
    blockers.set(bead.id, result)
    return result
  }
  const deferred = (bead: Bead, seen = new Set<string>()): boolean => {
    if (bead.status === 'deferred' && (bead.deferUntil === undefined || bead.deferUntil > now)) return true
    if (bead.deferUntil !== undefined && bead.deferUntil > now) return true
    const parent = bead.parent ? byId.get(bead.parent) : undefined
    if (!parent || seen.has(parent.id)) return false
    return deferred(parent, seen.add(parent.id))
  }
  const state = new Map<string, BeadState>()
  const dependents = new Map<string, string[]>()
  for (const bead of issues) {
    const held = collect(bead)
    state.set(
      bead.id,
      isDone(bead, now)
        ? 'closed'
        : deferred(bead)
          ? 'deferred'
          : bead.type === 'gate'
            ? 'waiting'
            : bead.status === 'in_progress'
              ? 'active'
              : held.length
                ? 'blocked'
                : 'ready',
    )
    if (isDone(bead, now)) continue
    for (const dep of bead.deps)
      if ((BLOCKING_DEP_TYPES as readonly string[]).includes(dep.type)) dependents.set(dep.on, [...(dependents.get(dep.on) ?? []), bead.id])
  }
  return { byId, children, blockers, state, dependents }
}

/** Issues an agent may start now: ready leaves and tasks (never an epic that has children), most urgent first. */
export function readyBeads(issues: readonly Bead[], index = indexBeads(issues)): Bead[] {
  return issues.filter((bead) => index.state.get(bead.id) === 'ready' && !(bead.type === 'epic' && index.children.get(bead.id)?.length)).sort(compareBeads)
}

/**
 * The path that would make `from` depend on itself if it came to depend on `on`, or null.
 * Blocking edges and parent-child both order work, so both are followed.
 */
export function findCycle(issues: readonly Bead[], from: string, on: string): string[] | null {
  const byId = new Map(issues.map((bead) => [bead.id, bead]))
  const waitsOn = (id: string): string[] => {
    const bead = byId.get(id)
    if (!bead) return []
    return [
      ...bead.deps.filter((dep) => (BLOCKING_DEP_TYPES as readonly string[]).includes(dep.type)).map((dep) => dep.on),
      ...(bead.parent ? [bead.parent] : []),
    ]
  }
  const seen = new Set<string>()
  const walk = (id: string, path: string[]): string[] | null => {
    if (id === from) return [...path, id]
    if (seen.has(id)) return null
    seen.add(id)
    for (const next of waitsOn(id)) {
      const found = walk(next, [...path, id])
      if (found) return found
    }
    return null
  }
  return walk(on, [from])
}

export type Rollup = { total: number; closed: number; active: number; ready: number; blocked: number }
export function rollup(id: string, index: BeadIndex): Rollup {
  const result: Rollup = { total: 0, closed: 0, active: 0, ready: 0, blocked: 0 }
  const seen = new Set<string>([id])
  const walk = (parent: string) => {
    for (const child of index.children.get(parent) ?? []) {
      if (seen.has(child.id)) continue
      seen.add(child.id)
      if (index.children.get(child.id)?.length) {
        walk(child.id)
        continue
      }
      result.total++
      const state = index.state.get(child.id)
      if (state === 'closed') result.closed++
      else if (state === 'active') result.active++
      else if (state === 'ready') result.ready++
      else result.blocked++
    }
  }
  walk(id)
  return result
}

export const progressBar = (done: number, total: number, width: number) => {
  const filled = total ? Math.round((done / total) * width) : 0
  return '█'.repeat(filled) + '░'.repeat(Math.max(0, width - filled))
}

export type TreeRow = { bead: Bead; depth: number; hasChildren: boolean; last: boolean }
/** Roots (epics first) and their descendants, skipping the subtrees of folded ids. */
export function beadTree(issues: readonly Bead[], index: BeadIndex, folded: ReadonlySet<string> = new Set()): TreeRow[] {
  const rows: TreeRow[] = []
  const seen = new Set<string>()
  const walk = (bead: Bead, depth: number, last: boolean) => {
    if (seen.has(bead.id)) return
    seen.add(bead.id)
    const kids = index.children.get(bead.id) ?? []
    rows.push({ bead, depth, hasChildren: kids.length > 0, last })
    if (!folded.has(bead.id)) kids.forEach((kid, at) => walk(kid, depth + 1, at === kids.length - 1))
  }
  const roots = issues
    .filter((bead) => !bead.parent || !index.byId.has(bead.parent))
    .sort((a, b) => Number(!index.children.get(a.id)) - Number(!index.children.get(b.id)) || compareBeads(a, b))
  roots.forEach((root, at) => walk(root, 0, at === roots.length - 1))
  return rows
}

export const BOARD_COLUMNS = ['ready', 'blocked', 'active', 'closed'] as const
export type BoardColumn = (typeof BOARD_COLUMNS)[number]
/** Kanban lanes. Gates and deferred work sit with the blocked; the newest closed come first. */
export function boardColumns(issues: readonly Bead[], index: BeadIndex): Record<BoardColumn, Bead[]> {
  const columns: Record<BoardColumn, Bead[]> = { ready: [], blocked: [], active: [], closed: [] }
  for (const bead of issues) {
    if (bead.type === 'epic' && index.children.get(bead.id)?.length) continue
    const state = index.state.get(bead.id)!
    columns[state === 'waiting' || state === 'deferred' ? 'blocked' : state].push(bead)
  }
  for (const key of ['ready', 'blocked', 'active'] as const) columns[key].sort(compareBeads)
  columns.closed.sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0))
  return columns
}

export type GraphEdge = { from: string; to: string; type: DepType; critical: boolean }
export type GraphLayout = { layers: string[][]; edges: GraphEdge[]; critical: string[]; /** Issues with no blocking edge at all. */ loose: string[] }

/**
 * A layered view of the blocking graph: an issue sits one layer right of its deepest
 * blocker, so everything in a layer can run in parallel. Closed issues are left out
 * unless asked for. The critical path is the longest chain of unfinished work.
 */
export function graphLayout(issues: readonly Bead[], index: BeadIndex, options: { includeClosed?: boolean; root?: string } = {}): GraphLayout {
  let pool = issues.filter((bead) => options.includeClosed || index.state.get(bead.id) !== 'closed')
  if (options.root) {
    const inside = new Set([options.root])
    for (let grew = true; grew;) {
      grew = false
      for (const bead of pool)
        if (bead.parent && inside.has(bead.parent) && !inside.has(bead.id)) {
          inside.add(bead.id)
          grew = true
        }
    }
    pool = pool.filter((bead) => inside.has(bead.id) && bead.id !== options.root)
  }
  const ids = new Set(pool.map((bead) => bead.id))
  const edges: GraphEdge[] = pool.flatMap((bead) =>
    bead.deps
      .filter((dep) => (BLOCKING_DEP_TYPES as readonly string[]).includes(dep.type) && ids.has(dep.on))
      .map((dep) => ({ from: dep.on, to: bead.id, type: dep.type, critical: false })),
  )
  const incoming = new Map<string, string[]>()
  for (const edge of edges) incoming.set(edge.to, [...(incoming.get(edge.to) ?? []), edge.from])
  const connected = new Set(edges.flatMap((edge) => [edge.from, edge.to]))
  const depth = new Map<string, number>()
  const via = new Map<string, string>()
  const rank = (id: string, stack: Set<string>): number => {
    const known = depth.get(id)
    if (known !== undefined) return known
    if (stack.has(id)) return 0
    stack.add(id)
    let best = 0
    for (const from of incoming.get(id) ?? []) {
      const next = rank(from, stack) + 1
      if (next > best) {
        best = next
        via.set(id, from)
      }
    }
    stack.delete(id)
    depth.set(id, best)
    return best
  }
  const layers: string[][] = []
  for (const bead of [...pool].sort(compareBeads)) {
    if (!connected.has(bead.id)) continue
    const at = rank(bead.id, new Set())
    ;(layers[at] ??= []).push(bead.id)
  }
  // Order each layer by where its blockers sit, which keeps edges from crossing.
  const row = new Map<string, number>()
  layers.forEach((layer) => {
    const weight = (id: string) => {
      const from = incoming.get(id) ?? []
      return from.length ? from.reduce((sum, item) => sum + (row.get(item) ?? 0), 0) / from.length : Number.MAX_SAFE_INTEGER
    }
    layer.sort((a, b) => weight(a) - weight(b))
    layer.forEach((id, at) => row.set(id, at))
  })
  const critical: string[] = []
  const open = (id: string) => index.state.get(id) !== 'closed'
  const end = [...connected].filter(open).sort((a, b) => (depth.get(b) ?? 0) - (depth.get(a) ?? 0))[0]
  for (let at: string | undefined = end; at && open(at) && !critical.includes(at); at = via.get(at)) critical.unshift(at)
  if (critical.length < 2) critical.length = 0
  for (const edge of edges) {
    const at = critical.indexOf(edge.from)
    edge.critical = at >= 0 && critical[at + 1] === edge.to
  }
  return {
    layers,
    edges,
    critical,
    loose: pool
      .filter((bead) => !connected.has(bead.id) && !(bead.type === 'epic' && index.children.get(bead.id)?.length))
      .sort(compareBeads)
      .map((bead) => bead.id),
  }
}

/** Everything an issue waits on and everything waiting on it, transitively: what a graph highlights. */
export function lineage(id: string, edges: readonly GraphEdge[]): Set<string> {
  const result = new Set([id])
  for (const [near, far] of [
    ['from', 'to'],
    ['to', 'from'],
  ] as const) {
    const queue = [id]
    while (queue.length) {
      const at = queue.pop()!
      for (const edge of edges)
        if (edge[near] === at && !result.has(edge[far])) {
          result.add(edge[far])
          queue.push(edge[far])
        }
    }
  }
  return result
}

export type TimelineDay = { day: string; created: number; closed: number; open: number; done: number }
const DAY = 86_400_000
export const dayKey = (at: number) => {
  const date = new Date(at)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
/** Per local day: issues created and closed, and the running open/done totals (burn-up). */
export function timeline(issues: readonly Bead[], days = 14, now = Date.now()): TimelineDay[] {
  const result: TimelineDay[] = []
  const noon = new Date(now)
  noon.setHours(12, 0, 0, 0)
  for (let back = days - 1; back >= 0; back--) {
    const day = dayKey(noon.getTime() - back * DAY)
    result.push({
      day,
      created: issues.filter((bead) => dayKey(bead.createdAt) === day).length,
      closed: issues.filter((bead) => bead.closedAt !== undefined && dayKey(bead.closedAt) === day).length,
      open: issues.filter((bead) => dayKey(bead.createdAt) <= day && !(bead.closedAt !== undefined && dayKey(bead.closedAt) <= day)).length,
      done: issues.filter((bead) => bead.closedAt !== undefined && dayKey(bead.closedAt) <= day).length,
    })
  }
  return result
}

/** Who closed what, most first. */
export function closers(issues: readonly Bead[]): { by: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const bead of issues) if (bead.closedBy) counts.set(bead.closedBy, (counts.get(bead.closedBy) ?? 0) + 1)
  return [...counts].map(([by, count]) => ({ by, count })).sort((a, b) => b.count - a.count)
}

export function searchBeads(issues: readonly Bead[], query: string): Bead[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return [...issues]
  return issues.filter((bead) => {
    const text = `${bead.id} ${bead.title} ${bead.labels.join(' ')} ${bead.assignee ?? ''} ${bead.type} ${bead.description}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

export type QuickAdd = { title: string; type?: BeadType; priority?: number; labels: string[]; parent?: string }
/** One typed line: `Fix login !1 #auth type:bug @bd-a1b2` (priority, label, type, parent). */
export function parseQuickAdd(line: string): QuickAdd {
  const result: QuickAdd = { title: '', labels: [] }
  const words: string[] = []
  for (const word of line.trim().split(/\s+/)) {
    if (/^![0-4]$/.test(word)) result.priority = Number(word.slice(1))
    else if (/^#[\w-]+$/.test(word)) result.labels.push(word.slice(1))
    else if (word.startsWith('type:') && (BEAD_TYPES as readonly string[]).includes(word.slice(5))) result.type = word.slice(5) as BeadType
    else if (/^@[a-z]{1,8}-[a-z0-9]+(\.\d+)*$/.test(word)) result.parent = word.slice(1)
    else words.push(word)
  }
  result.title = words.join(' ')
  return result
}

export const beadLine = (bead: Bead, index: BeadIndex) => {
  const state = index.state.get(bead.id)!
  const held = state === 'blocked' ? ` ⟵ ${index.blockers.get(bead.id)!.slice(0, 4).join(', ')}` : ''
  return `${STATE_GLYPH[state]} ${bead.id} P${bead.priority} ${bead.type} ${bead.title}${bead.assignee ? ` @${bead.assignee}` : ''}${held}`
}

export function beadDetail(bead: Bead, index: BeadIndex): string {
  const state = index.state.get(bead.id)!
  const lines = [
    `${bead.id}  ${bead.title}`,
    `${bead.type} · P${bead.priority} ${PRIORITY_LABELS[bead.priority]} · ${STATE_LABEL[state]}${bead.assignee ? ` · @${bead.assignee}` : ''}${bead.labels.length ? ` · ${bead.labels.map((label) => `#${label}`).join(' ')}` : ''}`,
  ]
  if (bead.parent) lines.push(`parent: ${bead.parent}`)
  if (bead.gate)
    lines.push(
      `gate: ${bead.gate.kind}${bead.gate.ref ? ` ${bead.gate.ref}` : ''}${bead.gate.until ? ` until ${new Date(bead.gate.until).toISOString()}` : ''}`,
    )
  if (bead.description) lines.push('', bead.description)
  if (bead.deps.length) lines.push('', 'Depends on:', ...bead.deps.map((dep) => `  ${dep.type} ${dep.on} ${index.byId.get(dep.on)?.title ?? ''}`))
  const waiting = index.dependents.get(bead.id)
  if (waiting?.length) lines.push('', `Blocks: ${waiting.join(', ')}`)
  const kids = index.children.get(bead.id)
  if (kids?.length) lines.push('', 'Children:', ...kids.map((kid) => `  ${beadLine(kid, index)}`))
  if (bead.closeReason) lines.push('', `Closed: ${bead.closeReason}`)
  if (bead.comments.length) lines.push('', 'Comments:', ...bead.comments.slice(-20).map((comment) => `  ${comment.by}: ${comment.text}`))
  return lines.join('\n')
}

export const BEADS_CONTEXT_TAG = 'brumby_beads'
/** The bounded briefing a session gets: its own claims, the top of the ready queue, and how to drive the tracker. */
export function primeText(
  issues: readonly Bead[],
  options: { command: string; cwd: string; session?: { provider: string; sessionId: string }; now?: number },
): string {
  const index = indexBeads(issues, options.now)
  const session = options.session
  const mine = session
    ? issues.filter((bead) => index.state.get(bead.id) !== 'closed' && bead.sessions.some((item) => item.sessionId === session.sessionId))
    : []
  const ready = readyBeads(issues, index)
  const who = session ? ` --session ${session.provider}:${session.sessionId} --as ${session.provider}` : ''
  const short = (bead: Bead) => beadLine(bead, index).slice(0, 200)
  return [
    `<${BEADS_CONTEXT_TAG}>`,
    'This repository tracks work as Beads issues. Use them instead of markdown TODO lists: claim before you start, file what you discover, close with what you verified.',
    'Use the beads_* tools if you have them; otherwise the commands below.',
    ...(mine.length ? ['Linked to this session:', ...mine.slice(0, 8).map(short)] : []),
    ready.length ? `Ready now (${ready.length}):` : 'Nothing is ready right now.',
    ...ready.slice(0, 6).map(short),
    `Commands (run from ${options.cwd}):`,
    `  ${options.command} ready | show <id> | list`,
    `  ${options.command} claim <id>${who}`,
    `  ${options.command} close <id> --reason "what was done and verified"${who}`,
    `  ${options.command} create "title" --type bug --priority 1 --discovered-from <id>${who}`,
    `  ${options.command} dep add <id> <blocker-id>`,
    `</${BEADS_CONTEXT_TAG}>`,
  ].join('\n')
}
