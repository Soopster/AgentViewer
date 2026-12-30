// The Coordinator rail's rows, shared by the TUI and the Web: runs under date
// folders, their agents under them, and whoever waits on the user lifted to the top.
import type { ProtocolAgent, ProtocolRun, ProtocolRunSnapshot } from './agentProtocol'
import { coordinatorAttention } from './coordinatorAttention'
import { coordinatorPickerState, type CoordinatorPickerFilter, type CoordinatorPickerState } from './coordinatorSignals'
import { isDateBucketCollapsedByDefault, sidebarDateBucket } from './sessionSidebarModel'
import type { MachineRoster } from './tui/machines'

/** Where a run lives: this process's ledger (no machine) or another machine's daemon. */
export type CoordinatorMachineRef = { name: string; baseUrl: string }

export type CoordinatorSidebarEntry =
  | { type: 'machine'; key: string; machine: CoordinatorMachineRef; agentCount: number; error: string | null }
  | {
      type: 'run'
      key: string
      runId: string
      run: ProtocolRun
      agentCount: number
      machine?: CoordinatorMachineRef
      /** A finished run with nobody waiting on the user starts folded; a click or `e` changes it. */
      defaultFolded: boolean
      folded: boolean
    }
  | { type: 'group'; key: string; label: string; count: number }
  /** Today / Yesterday / … over runs by when they started, as the sessions rail buckets sessions. */
  | { type: 'date'; key: string; label: string; count: number; defaultFolded: boolean; folded: boolean }
  | {
      type: 'agent'
      key: string
      runId: string
      agent: ProtocolAgent
      isLast: boolean
      taskTitle: string | null
      state: CoordinatorPickerState
      machine?: CoordinatorMachineRef
    }

/** The labels of the agent-state filter. */
export const COORDINATOR_FILTER_LABELS: Record<CoordinatorPickerFilter, string> = {
  all: 'All',
  blocked: 'Needs you',
  working: 'Working',
  done: 'To review',
  idle: 'Idle',
}

/** Sidebar analogue of buildSidebarEntries: one header per run, lead first then
 * teammates in roster order — mirrors the topology tree already used in
 * CoordinationControlCenter, flattened for a linear list like project groups
 * flatten into session rows. */
export function buildCoordinatorEntries(
  runs: readonly ProtocolRun[],
  snapshots: ReadonlyMap<string, ProtocolRunSnapshot>,
  filter: CoordinatorPickerFilter = 'all',
  reviewedFor: (snapshot: ProtocolRunSnapshot) => readonly string[] = () => [],
  machines: readonly MachineRoster[] = [],
  query = '',
  foldToggles: ReadonlySet<string> = new Set(),
): CoordinatorSidebarEntry[] {
  return shapeEntries(buildListedEntries(runs, snapshots, filter, reviewedFor, machines, query), filter, query, foldToggles)
}

function buildListedEntries(
  runs: readonly ProtocolRun[],
  snapshots: ReadonlyMap<string, ProtocolRunSnapshot>,
  filter: CoordinatorPickerFilter,
  reviewedFor: (snapshot: ProtocolRunSnapshot) => readonly string[],
  machines: readonly MachineRoster[],
  query: string,
): CoordinatorSidebarEntry[] {
  const entries = buildRunEntries(runs, snapshots, filter, reviewedFor, undefined, query)
  for (const roster of machines) {
    const machine = { name: roster.name, baseUrl: roster.baseUrl }
    const remote = buildRunEntries(roster.runs, roster.snapshots, filter, reviewedFor, machine, query)
    const agentCount = remote.filter((entry) => entry.type === 'agent').length
    // A machine that cannot be read is always shown: a list that silently
    // drops a machine answers "nobody there needs you" when it does not know.
    if ((filter !== 'all' || query.trim()) && agentCount === 0 && !roster.error) continue
    entries.push({ type: 'machine', key: `machine:${roster.name}`, machine, agentCount, error: roster.error }, ...remote)
  }
  return entries
}

export const ENDED_RUN_STATUSES = new Set(['completed', 'failed', 'stopped'])
export const STALE_RUN_MS = 24 * 60 * 60 * 1000
export const NEEDS_YOU_GROUP_KEY = 'group:needs-you'

/**
 * The sessions rail's shape, applied to agents.
 *
 * - Anyone waiting on the user is lifted into a NEEDS YOU group at the top (its own key, `needs:` + the agent's,
 *   since a key names one row) and leaves its run's tree, as a lifted session leaves its project. Under a state
 *   filter the list is already that state, so nothing is lifted.
 * - Runs fall into the sessions rail's date buckets by when they started, and This month and Older start folded
 *   as they do there. Nobody waiting is hidden by that: anyone waiting is already in NEEDS YOU.
 * - A run starts folded to its heading once it has ended, or once nothing has happened in it
 *   for `STALE_RUN_MS`: a run nothing ever finalized still says "running" weeks later.
 *
 * A search unfolds everything: a match hidden in a folded run is not a match anyone can see.
 */
function shapeEntries(
  entries: readonly CoordinatorSidebarEntry[],
  filter: CoordinatorPickerFilter,
  query: string,
  foldToggles: ReadonlySet<string>,
  now = new Date(),
): CoordinatorSidebarEntry[] {
  const lifted =
    filter === 'all'
      ? entries.filter((entry): entry is Extract<CoordinatorSidebarEntry, { type: 'agent' }> => entry.type === 'agent' && entry.state === 'blocked')
      : []
  const liftedKeys = new Set(lifted.map((entry) => entry.key))
  const searching = Boolean(query.trim())
  const isFolded = (key: string, byDefault: boolean) => !searching && (foldToggles.has(key) ? !byDefault : byDefault)
  const bucketKeyOf = new Map<string, string>()
  const buckets = new Map<string, { label: string; count: number }>()
  for (const entry of entries) {
    if (entry.type !== 'run') continue
    const label = sidebarDateBucket(Date.parse(entry.run.createdAt) || 0, now)
    const key = `date:${entry.machine ? `${entry.machine.name}/` : ''}${label}`
    bucketKeyOf.set(entry.key, key)
    const bucket = buckets.get(key) ?? { label, count: 0 }
    bucket.count += 1
    buckets.set(key, bucket)
  }
  const rest: CoordinatorSidebarEntry[] = []
  let currentBucket: string | null = null
  let bucketFolded = false
  let runFolded = false
  for (const entry of entries) {
    if (entry.type === 'machine') {
      currentBucket = null
      bucketFolded = runFolded = false
      rest.push(entry)
    } else if (entry.type === 'run') {
      const bucketKey = bucketKeyOf.get(entry.key)!
      if (bucketKey !== currentBucket) {
        currentBucket = bucketKey
        const bucket = buckets.get(bucketKey)!
        const defaultFolded = isDateBucketCollapsedByDefault(bucket.label)
        bucketFolded = isFolded(bucketKey, defaultFolded)
        rest.push({ type: 'date', key: bucketKey, label: bucket.label, count: bucket.count, defaultFolded, folded: bucketFolded })
      }
      runFolded = isFolded(entry.key, entry.defaultFolded)
      if (!bucketFolded) rest.push({ ...entry, folded: runFolded })
    } else if (entry.type === 'agent') {
      if (!bucketFolded && !runFolded && !liftedKeys.has(entry.key)) rest.push(entry)
    } else {
      rest.push(entry)
    }
  }
  // Removing lifted agents can leave a tree whose last row is not marked last.
  const shaped = rest.map((entry, index) => {
    if (entry.type !== 'agent') return entry
    const next = rest[index + 1]
    const isLast = !(next?.type === 'agent' && next.runId === entry.runId)
    return entry.isLast === isLast ? entry : { ...entry, isLast }
  })
  if (lifted.length === 0) return shaped
  return [
    { type: 'group', key: NEEDS_YOU_GROUP_KEY, label: 'NEEDS YOU', count: lifted.length },
    ...lifted.map((entry, index) => ({ ...entry, key: `needs:${entry.key}`, isLast: index === lifted.length - 1 })),
    ...shaped,
  ]
}

function buildRunEntries(
  runs: readonly ProtocolRun[],
  snapshots: ReadonlyMap<string, ProtocolRunSnapshot>,
  filter: CoordinatorPickerFilter,
  reviewedFor: (snapshot: ProtocolRunSnapshot) => readonly string[],
  machine?: CoordinatorMachineRef,
  query = '',
): CoordinatorSidebarEntry[] {
  // Run and agent ids are only unique within one ledger.
  const scope = machine ? `${machine.name}/` : ''
  const needle = query.trim().toLowerCase()
  const entries: CoordinatorSidebarEntry[] = []
  for (const run of runs) {
    const snapshot = snapshots.get(run.id)
    const agents = snapshot?.agents ?? []
    const tasksById = new Map((snapshot?.tasks ?? []).map((task) => [task.id, task]))
    const reviewed = snapshot ? reviewedFor(snapshot) : []
    const ordered = [...agents.filter((agent) => agent.role === 'lead'), ...agents.filter((agent) => agent.role !== 'lead')]
    const attention = snapshot ? coordinatorAttention(snapshot) : []
    const stated = ordered.map((agent) => ({
      agent,
      state: snapshot ? coordinatorPickerState(agent, snapshot, reviewed, attention) : ('unknown' as const),
    }))
    const taskTitleOf = (agent: ProtocolAgent) => (agent.taskId ? tasksById.get(agent.taskId)?.title : undefined) ?? null
    const byState = filter === 'all' ? stated : stated.filter((entry) => entry.state === filter)
    const titleMatches = !needle || run.prompt.toLowerCase().includes(needle)
    const visible = titleMatches
      ? byState
      : byState.filter(({ agent }) => agent.name.toLowerCase().includes(needle) || (taskTitleOf(agent) ?? '').toLowerCase().includes(needle))
    // A filtered list is a list of agents, as herdr's picker is; a run with
    // none of them is noise between the ones that matter. A search keeps a run
    // whose title matches even when it has no agents to show.
    if (filter !== 'all' && visible.length === 0) continue
    if (needle && !titleMatches && visible.length === 0) continue
    // Anyone waiting in a folded run is still listed: NEEDS YOU lifts them out of it.
    const defaultFolded = ENDED_RUN_STATUSES.has(run.status) || Date.now() - (Date.parse(run.updatedAt) || 0) > STALE_RUN_MS
    entries.push({
      type: 'run',
      key: `run:${scope}${run.id}`,
      runId: run.id,
      run,
      agentCount: stated.length,
      defaultFolded,
      folded: defaultFolded,
      ...(machine ? { machine } : {}),
    })
    visible.forEach(({ agent, state }, index) => {
      entries.push({
        type: 'agent',
        key: `run-agent:${scope}${run.id}:${agent.id}`,
        runId: run.id,
        agent,
        isLast: index === visible.length - 1,
        taskTitle: taskTitleOf(agent),
        state,
        ...(machine ? { machine } : {}),
      })
    })
  }
  return entries
}

/** Every agent, whatever the filter, search or folding hides: the counts say what is there, not what is shown. */
export function countCoordinatorStates(
  runs: readonly ProtocolRun[],
  snapshots: ReadonlyMap<string, ProtocolRunSnapshot>,
  machines: readonly MachineRoster[] = [],
  reviewedFor: (snapshot: ProtocolRunSnapshot) => readonly string[] = () => [],
): Record<CoordinatorPickerState, number> {
  const counts: Record<CoordinatorPickerState, number> = { blocked: 0, working: 0, done: 0, idle: 0, unknown: 0 }
  for (const entry of buildListedEntries(runs, snapshots, 'all', reviewedFor, machines, '')) if (entry.type === 'agent') counts[entry.state] += 1
  return counts
}
