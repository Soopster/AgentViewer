/** @jsxImportSource @opentui/react */
import { KeyHints } from '../../../tui/opentui/shell/sdk'
import { PopoverDetachButton, popoverFrameCells, popoverRootProps, useTuiIcons } from '../../../tui/opentui/shell/sdk'
import type { BoxRenderable, ScrollBoxRenderable } from '@opentui/core'
import { useMemo, useEffect, useRef, type RefObject } from 'react'
import type { AgentProtocolEvent, ProtocolAgent, ProtocolRun, ProtocolRunSnapshot, ProtocolTask } from '../../../lib/agentProtocol'
import type { WorktreeTask } from '../../../lib/tui/service'
import { getProviderAccent, type TuiThemePalette } from '../../../tui/theme'

export type ControlCenterSection = 'overview' | 'team' | 'tasks' | 'events'

type FleetSummary = {
  agents: number
  working: number
  queued: number
  providers: ReadonlyMap<string, number>
}

export type TaskFilter = 'all' | 'attention' | 'active' | 'done'
export type EventFilter = 'all' | 'attention' | 'messages' | 'tasks'

type Props = {
  theme: TuiThemePalette
  width: number
  height: number
  /** Fill the given box inside a window, with no frame of its own. */
  docked?: boolean
  /** Shows the `⧉ window` button: break the control center out into a window. */
  onDetach?: () => void
  zoom: boolean
  taskDetailRef: RefObject<ScrollBoxRenderable | null>
  eventDetailRef: RefObject<ScrollBoxRenderable | null>
  runs: ProtocolRun[]
  runId: string | null
  snapshot: ProtocolRunSnapshot | null
  fleetSnapshots: ReadonlyMap<string, ProtocolRunSnapshot>
  filteredTasks: ProtocolTask[]
  filteredEvents: AgentProtocolEvent[]
  fleet: FleetSummary
  worktreeStats: Map<string, WorktreeTask>
  section: ControlCenterSection
  selectedTask: ProtocolTask | null
  inspectedAgent: ProtocolAgent | null
  selectedEvent: AgentProtocolEvent | null
  selectedLocks: ProtocolRunSnapshot['locks']
  taskFilter: TaskFilter
  eventFilter: EventFilter
  taskCounts: { filter: TaskFilter; count: number }[]
  eventCounts: { filter: EventFilter; count: number }[]
  onTaskFilter: (filter: TaskFilter) => void
  selectedTaskPlanState?: 'awaiting' | 'approved' | 'rejected'
  canCopyJoinCommand: boolean
  now: number
  busy: boolean
  loadError: string | null
  messageTarget: string | null
  messageDraft: string
  pendingLabel: string | null
  onMessageDraft: (value: string) => void
  onSubmitMessage: () => void
  // Runs and tasks scroll independently. Wheel steps select agents and events.
  onFocusSection?: (section: ControlCenterSection) => void
  onSelectRun?: (runId: string) => void
  onSelectTask?: (taskId: string) => void
  onSelectAgent?: (agentId: string) => void
  onSelectEvent?: (eventIndex: number) => void
  onEventFilter?: (filter: EventFilter) => void
  onScrollSection?: (section: ControlCenterSection, delta: number) => void
  onActivateSelection?: (section: ControlCenterSection) => void
}

const PROVIDERS = ['codex', 'claude', 'copilot', 'opencode', 'pi', 'acp'] as const
const ACTIVE_TASKS = new Set(['claimed', 'planning', 'planned', 'in_progress'])
const TERMINAL_TASKS = new Set(['completed', 'failed', 'cancelled'])
export const ATTENTION_EVENTS = new Set([
  'agent.blocked',
  'task.failed',
  'lock.denied',
  'plan.rejected',
  'review.requested',
  'phase.reported',
  'phase.rejected',
  'decision.raised',
  'model.drift',
])
const STUCK_AGENT_STATUSES = new Set(['blocked', 'failed', 'stopped'])
const ERROR_EVENT_TYPES = new Set(['task.failed', 'agent.blocked'])
const LIVE_AGENT_STATUSES = new Set(['ready', 'idle', 'working', 'blocked'])
const AGENT_FRESH_MS = 90_000
const AGENT_DEAD_MS = 5 * 60_000

type AgentLiveness = 'fresh' | 'stale' | 'dead'
type EventClass = 'message' | 'finding' | 'task' | 'lock' | 'plan' | 'run'

function paneNumber(section: ControlCenterSection): number {
  return section === 'overview' ? 1 : section === 'tasks' ? 2 : section === 'team' ? 3 : 4
}

function fit(text: string, max: number): string {
  if (max <= 0) return ''
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`
}

// Write spaces as well as glyphs to avoid stale cells after a selection change.
function wrapPadded(text: string, width: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (let word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line && line.length + word.length + 1 > width) {
        lines.push(line)
        line = ''
      }
      while (word.length > width) {
        lines.push(word.slice(0, width))
        word = word.slice(width)
      }
      line = line ? `${line} ${word}` : word
    }
    lines.push(line)
  }
  return lines.map((line) => line.padEnd(width))
}

function age(iso: string | undefined, now: number): string {
  if (!iso) return '—'
  const seconds = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`
}

function clock(iso: string | undefined): string {
  if (!iso) return '--:--:--'
  const parsed = new Date(iso)
  return Number.isNaN(parsed.getTime()) ? '--:--:--' : parsed.toLocaleTimeString('en-GB', { hour12: false })
}

function elapsed(startIso: string | undefined, end: number | string): string {
  if (!startIso) return '—'
  const start = new Date(startIso).getTime()
  const finish = typeof end === 'number' ? end : new Date(end).getTime()
  const seconds = Math.max(0, Math.floor((finish - start) / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`
}

function activitySparkline(events: AgentProtocolEvent[], width: number): string {
  const safeWidth = Math.max(width, 1)
  if (events.length === 0) return '·'.repeat(safeWidth)
  const stamps = events.map((event) => new Date(event.timestamp ?? 0).getTime()).filter(Number.isFinite)
  if (stamps.length === 0) return '▁'.repeat(safeWidth)
  const start = Math.min(...stamps)
  const span = Math.max(Math.max(...stamps) - start, 1)
  const buckets = Array.from({ length: safeWidth }, () => 0)
  for (const stamp of stamps) {
    const index = Math.min(safeWidth - 1, Math.floor(((stamp - start) / span) * safeWidth))
    buckets[index] += 1
  }
  const peak = Math.max(...buckets, 1)
  const bars = '▁▂▃▄▅▆▇█'
  return buckets.map((value) => bars[Math.round((value / peak) * (bars.length - 1))]).join('')
}

function runTitle(run: ProtocolRun): string {
  return run.prompt.split('\n')[0]?.trim() || run.id
}

function visibleWindow<T>(items: T[], selectedIndex: number, limit: number): T[] {
  if (items.length <= limit) return items
  if (selectedIndex < 0) return items.slice(0, limit)
  const start = Math.max(0, Math.min(selectedIndex - Math.floor(limit / 2), items.length - limit))
  return items.slice(start, start + limit)
}

export function taskStage(task: ProtocolTask): 'queued' | 'active' | 'verify' {
  const phase = task.phase?.trim().toLowerCase()
  if (phase === 'queued' || phase === 'active' || phase === 'verify') return phase
  if (task.status === 'pending') return 'queued'
  return TERMINAL_TASKS.has(task.status) || task.status === 'blocked' ? 'verify' : 'active'
}

function taskMarker(task: ProtocolTask): string {
  if (task.status === 'completed') return '[x]'
  if (task.status === 'failed' || task.status === 'blocked') return '[!]'
  if (task.status === 'cancelled') return '[-]'
  return ACTIVE_TASKS.has(task.status) ? '[>]' : '[ ]'
}

function workflowTone(run: ProtocolRun, theme: TuiThemePalette): string {
  if (run.status === 'completed') return theme.green
  if (run.status === 'failed' || run.status === 'blocked') return theme.red
  if (run.status === 'running' || run.status === 'synthesizing') return theme.green
  return theme.dim
}

function taskTone(task: ProtocolTask, theme: TuiThemePalette): string {
  if (task.status === 'completed') return theme.green
  if (task.status === 'failed' || task.status === 'blocked') return theme.red
  if (ACTIVE_TASKS.has(task.status)) return theme.cyan
  return theme.dim
}

function agentLiveness(agent: ProtocolAgent, now: number): AgentLiveness {
  if (agent.turnActive) return 'fresh'
  if (agent.liveness) return agent.liveness.status
  if (!agent.lastSeenAt) return 'dead'
  const heartbeatAge = Math.max(0, now - new Date(agent.lastSeenAt).getTime())
  if (heartbeatAge <= AGENT_FRESH_MS) return 'fresh'
  return heartbeatAge <= AGENT_DEAD_MS ? 'stale' : 'dead'
}

function shortRunId(id: string): string {
  return id.length <= 10 ? id : id.slice(-6)
}

function contactLabel(agent: ProtocolAgent, now: number): string {
  if (agent.turnActive) return 'streaming'
  if (!LIVE_AGENT_STATUSES.has(agent.status)) return agent.status
  if (!agent.lastSeenAt && agent.liveness?.ageSeconds == null) return 'no heartbeat'
  const last = agent.lastSeenAt ? age(agent.lastSeenAt, now) : `${agent.liveness?.ageSeconds}s`
  return `${agentLiveness(agent, now) === 'fresh' ? 'seen' : 'stale'} ${last} ago`
}

// Count a run once, regardless of how many delivery rows a broadcast created.
function runSignals(snapshot: ProtocolRunSnapshot, now: number) {
  const { run, tasks, agents, events, locks, messages } = snapshot
  const terminal = ['completed', 'failed', 'stopped'].includes(run.status)
  const stale = terminal ? [] : agents.filter((agent) => LIVE_AGENT_STATUSES.has(agent.status) && agentLiveness(agent, now) !== 'fresh')
  const missing = stale.filter((agent) => !agent.lastSeenAt && agent.liveness?.ageSeconds == null).length
  const plans = new Set<string>()
  for (const event of events) {
    if (!event.taskId) continue
    if (event.type === 'task.planned') plans.add(event.taskId)
    if (event.type === 'plan.approved' || event.type === 'plan.rejected') plans.delete(event.taskId)
  }
  const review = run.requireReview && run.review.status === 'pending' && tasks.length > 0 && tasks.every((task) => TERMINAL_TASKS.has(task.status))
  const alerts = [
    [stale.length - missing, 'stale'],
    [missing, 'no heartbeat'],
    [agents.filter((agent) => agent.status === 'blocked' || agent.status === 'failed').length, 'agents blocked/failed'],
    [tasks.filter((task) => task.status === 'blocked').length, 'blocked'],
    [tasks.filter((task) => task.status === 'failed').length, 'failed'],
    [messages.filter((message) => message.replyRequired && !message.resolvedAt).length, 'replies due'],
    [messages.filter((message) => !message.deliveredAt).length, 'undelivered'],
    [locks.filter((lock) => lock.status === 'denied').length, 'denied locks'],
    [tasks.filter((task) => plans.has(task.id) && !TERMINAL_TASKS.has(task.status)).length, 'plans pending'],
    [run.phaseReports.filter((report) => report.status === 'awaiting_approval').length + Number(review), 'gates'],
    [tasks.flatMap((task) => task.receipt?.needsDecision ?? []).filter((d) => d.status === 'open').length, 'decisions'],
  ] as const
  const issues = alerts.filter(([count]) => count > 0)
  return { stale, issues, attention: run.status === 'failed' || run.status === 'blocked' || (!terminal && issues.length > 0) }
}

function eventClass(event: AgentProtocolEvent): EventClass {
  if (event.type === 'message' || event.type === 'handoff') return 'message'
  if (event.type === 'finding' || event.type === 'learning') return 'finding'
  if (event.type.startsWith('task.') || event.type.startsWith('agent.') || event.type === 'review.requested' || event.type === 'shutdown.requested')
    return 'task'
  if (event.type.startsWith('lock.')) return 'lock'
  if (event.type.startsWith('plan.')) return 'plan'
  return 'run'
}

function eventClassLabel(category: EventClass): string {
  return category === 'message' ? 'MSG' : category === 'finding' ? 'FIND' : category.toUpperCase()
}

function eventTone(event: AgentProtocolEvent, theme: TuiThemePalette): string {
  if (event.type === 'task.failed' || event.type === 'plan.rejected') return theme.red
  // Telemetry, not news. It fell through to the run colour, a pink that read
  // as an error on every teammate that reported its token count.
  if (event.type.startsWith('usage.')) return theme.dim
  if (ATTENTION_EVENTS.has(event.type)) return theme.amber
  const category = eventClass(event)
  if (category === 'message') return theme.violet
  if (category === 'finding' || event.type === 'task.completed' || event.type === 'plan.approved') return theme.green
  if (category === 'lock' || category === 'plan') return theme.amber
  if (category === 'run') return theme.pink
  return theme.cyan
}

function lockPathsOverlap(left: string, right: string): boolean {
  if (left === '**' || right === '**') return true
  const normalize = (value: string) => value.replace(/\/\*\*?$/, '').replace(/\/+$/, '')
  const a = normalize(left)
  const b = normalize(right)
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
}

export function CoordinationControlCenter({
  theme,
  width,
  height,
  docked = false,
  onDetach,
  zoom,
  taskDetailRef,
  eventDetailRef,
  runs,
  runId,
  snapshot,
  fleetSnapshots,
  filteredTasks,
  filteredEvents,
  fleet,
  worktreeStats,
  section,
  selectedTask,
  inspectedAgent,
  selectedEvent,
  selectedLocks,
  taskFilter,
  taskCounts,
  eventCounts,
  onTaskFilter,
  eventFilter,
  selectedTaskPlanState,
  canCopyJoinCommand,
  now,
  busy,
  loadError,
  messageTarget,
  messageDraft,
  pendingLabel,
  onMessageDraft,
  onSubmitMessage,
  onFocusSection,
  onSelectRun,
  onSelectTask,
  onSelectAgent,
  onSelectEvent,
  onEventFilter,
  onScrollSection,
  onActivateSelection,
}: Props) {
  const icons = useTuiIcons()
  const frame = popoverFrameCells(docked)
  const popW = docked ? width : Math.max(width - 2, 1)
  const popH = docked ? height : Math.max(height - 2, 1)
  const popTop = Math.max(Math.floor((height - popH) / 2), 0)
  const popLeft = Math.max(Math.floor((width - popW) / 2), 0)
  const innerW = Math.max(popW - frame, 1)
  const single = zoom || innerW < 112 || popH - frame < 34
  const headerH = 2
  const metricsH = 1
  const promptH = 1
  const footerH = 1
  const bodyH = Math.max(popH - headerH - metricsH - promptH - footerH - frame, 1)
  const leftW = single ? innerW : Math.floor(innerW * 0.27)
  const rightW = single ? innerW : Math.floor(innerW * 0.32)
  const centerW = single ? innerW : innerW - leftW - rightW - 2
  const inspectorH = single ? bodyH : Math.max(12, Math.min(16 + (snapshot?.agents.length ?? 0), Math.floor(bodyH * 0.44)))
  const showProviderCounts = innerW >= 165
  const showTaskColumns = centerW >= 58 && bodyH >= 19
  const showInspectorDetails = rightW >= 40 && inspectorH >= 17
  const showActivityColumns = rightW >= 56
  const listRef = useRef<ScrollBoxRenderable>(null)
  const runRow = useRef<BoxRenderable>(null)
  const boardRef = useRef<ScrollBoxRenderable>(null)
  const taskRow = useRef<BoxRenderable>(null)
  const scrollbars = useMemo(() => ({ trackOptions: { foregroundColor: theme.muted, backgroundColor: theme.surface3 } }), [theme])
  const boardRows = filteredTasks.length * 2 + 3
  // Sparse boards lend spare rows to the selected task without starving a long list.
  const spareRows = bodyH - (showTaskColumns ? 10 : 7) - boardRows
  const detailRows = bodyH < 19 ? 4 : Math.max(Math.floor(bodyH * 0.3), spareRows)
  const showList = !single || section === 'overview'
  const showBoard = !single || section === 'tasks'
  useEffect(() => {
    if (runRow.current) listRef.current?.scrollChildIntoView(runRow.current)
  }, [runId, showList, bodyH])
  useEffect(() => {
    if (taskRow.current) boardRef.current?.scrollChildIntoView(taskRow.current)
  }, [selectedTask?.id, selectedTask?.status, taskFilter, runId, showBoard, bodyH])
  useEffect(() => {
    taskDetailRef.current?.scrollTo(0)
  }, [taskDetailRef, runId, selectedTask?.id])
  useEffect(() => {
    eventDetailRef.current?.scrollTo(0)
  }, [eventDetailRef, runId, selectedEvent?.timestamp, selectedEvent?.summary])
  const run = snapshot?.run ?? null
  const agents = snapshot?.agents ?? []
  const tasks = snapshot?.tasks ?? []
  const locks = snapshot?.locks ?? []
  const messages = snapshot?.messages ?? []
  const events = snapshot?.events ?? []
  const agentsById = useMemo(() => new Map(agents.map((agent) => [agent.id, agent])), [agents])
  const taskById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks])
  const taskDependentsById = useMemo(() => {
    const dependents = new Map<string, string[]>()
    for (const task of tasks) {
      for (const dependencyId of task.blockedBy) {
        const current = dependents.get(dependencyId)
        if (current) current.push(task.id)
        else dependents.set(dependencyId, [task.id])
      }
    }
    return dependents
  }, [tasks])
  const taskBlockReasonById = useMemo(() => {
    const reasons = new Map<string, string>()
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index]
      if (!event.taskId || reasons.has(event.taskId)) continue
      if (event.type === 'agent.blocked' || event.type === 'task.failed' || event.type === 'plan.rejected' || event.type === 'lock.denied') {
        reasons.set(event.taskId, event.detail ?? event.summary ?? event.type)
      }
    }
    return reasons
  }, [events])
  const taskLockContentionById = useMemo(() => {
    const contention = new Map<string, string[]>()
    const active = locks.filter((lock) => lock.status === 'active')
    for (const denied of locks) {
      if (denied.status !== 'denied' || !denied.taskId) continue
      const holders = active.filter((lock) => lock.agentId !== denied.agentId && lockPathsOverlap(lock.path, denied.path))
      const labels =
        holders.length > 0 ? holders.map((lock) => `${lock.path}:${agentsById.get(lock.agentId)?.name ?? lock.agentId}`) : [`${denied.path}:denied`]
      const current = contention.get(denied.taskId)
      if (current) current.push(...labels)
      else contention.set(denied.taskId, labels)
    }
    return contention
  }, [agentsById, locks])
  const snapshotsById = useMemo(() => {
    const combined = new Map(fleetSnapshots)
    if (run && snapshot) combined.set(run.id, snapshot)
    return combined
  }, [fleetSnapshots, run, snapshot])
  const signals = useMemo(
    () =>
      new Map(
        runs.map((entry) => {
          const data = snapshotsById.get(entry.id)
          return [entry.id, data ? runSignals(data, now) : undefined] as const
        }),
      ),
    [runs, snapshotsById, now],
  )
  const attentionRuns = runs.filter((entry) => signals.get(entry.id)?.attention ?? ['blocked', 'failed'].includes(entry.status)).length
  const titles = useMemo(() => {
    const counts = new Map<string, number>()
    for (const entry of runs) counts.set(runTitle(entry), (counts.get(runTitle(entry)) ?? 0) + 1)
    return new Map(
      runs.map((entry) => {
        const title = runTitle(entry)
        if (counts.get(title) === 1 && title !== 'Interactive collaboration in this conversation') return [entry.id, title]
        const data = snapshotsById.get(entry.id)
        const topic = data?.tasks.find((task) => ACTIVE_TASKS.has(task.status))?.title || data?.tasks[0]?.title || data?.run.summary || title
        return [entry.id, `#${shortRunId(entry.id)}  ${topic.split('\n')[0]}`]
      }),
    )
  }, [runs, snapshotsById])
  const groupedRuns = useMemo(
    () => [
      { label: 'NEEDS ATTENTION', runs: runs.filter((entry) => entry.status === 'blocked' || entry.status === 'failed') },
      { label: 'OPEN', runs: runs.filter((entry) => ['planning', 'running', 'synthesizing'].includes(entry.status)) },
      { label: 'RECENT', runs: runs.filter((entry) => ['completed', 'stopped'].includes(entry.status)) },
    ],
    [runs],
  )
  const stagedTasks = useMemo(
    () => ({
      queued: filteredTasks.filter((task) => taskStage(task) === 'queued'),
      active: filteredTasks.filter((task) => taskStage(task) === 'active'),
      verify: filteredTasks.filter((task) => taskStage(task) === 'verify'),
    }),
    [filteredTasks],
  )
  const feedH = single ? bodyH : bodyH - inspectorH
  const activityDetailH = Math.max(4, Math.floor(feedH * 0.31))
  const eventRows = Math.max(feedH - activityDetailH - 4, 1)
  const selectedEventIndex = selectedEvent ? filteredEvents.indexOf(selectedEvent) : filteredEvents.length - 1
  const visibleEvents = visibleWindow(filteredEvents, selectedEventIndex, eventRows)
  const latestAgentEvent = inspectedAgent ? [...events].reverse().find((event) => event.agentId === inspectedAgent.id) : undefined
  const agentErrorEvent =
    inspectedAgent && STUCK_AGENT_STATUSES.has(inspectedAgent.status)
      ? [...events].reverse().find((event) => event.agentId === inspectedAgent.id && ERROR_EVENT_TYPES.has(event.type))
      : undefined
  const inspectedTask = inspectedAgent
    ? ((inspectedAgent.taskId ? taskById.get(inspectedAgent.taskId) : undefined) ??
      tasks.find((task) => task.ownerAgentId === inspectedAgent.id && ACTIVE_TASKS.has(task.status)) ??
      tasks.find((task) => task.ownerAgentId === inspectedAgent.id))
    : undefined
  const topologyAgents = useMemo(() => [...agents.filter((agent) => agent.role === 'lead'), ...agents.filter((agent) => agent.role !== 'lead')], [agents])
  const messageMetaByEvent = useMemo(() => {
    const buckets = new Map<string, ProtocolRunSnapshot['messages']>()
    for (const message of messages) {
      const key = `${message.fromAgentId}\u0000${message.body}`
      const current = buckets.get(key)
      if (current) current.push(message)
      else buckets.set(key, [message])
    }
    const byEvent = new Map<
      AgentProtocolEvent,
      {
        kind: ProtocolRunSnapshot['messages'][number]['kind']
        replyRequired: boolean
        unanswered: boolean
        recipient: string
        body: string
      }
    >()
    for (const event of events) {
      if (event.type !== 'message') continue
      const candidates = buckets.get(`${event.agentId}\u0000${event.summary ?? ''}`) ?? []
      const exact = candidates.filter((message) => message.createdAt === event.timestamp)
      const matching = exact.length > 0 ? exact : candidates
      if (matching.length === 0) continue
      const target =
        event.to && ['all', 'lead'].includes(event.to)
          ? event.to
          : [...new Set(matching.map((message) => agentsById.get(message.toAgentId)?.name ?? message.toAgentId))].join(',')
      byEvent.set(event, {
        kind: matching[0].kind,
        replyRequired: matching.some((message) => message.replyRequired),
        unanswered: matching.some((message) => message.replyRequired && !message.resolvedAt),
        recipient: target,
        body: matching[0].body,
      })
    }
    return byEvent
  }, [agentsById, events, messages])
  const inspectedMessages = useMemo(
    () => (inspectedAgent ? messages.filter((message) => message.fromAgentId === inspectedAgent.id || message.toAgentId === inspectedAgent.id) : []),
    [inspectedAgent, messages],
  )
  const inspectedTasks = useMemo(() => (inspectedAgent ? tasks.filter((task) => task.ownerAgentId === inspectedAgent.id) : []), [inspectedAgent, tasks])
  const inspectedDeniedLocks = useMemo(
    () => (inspectedAgent ? locks.filter((lock) => lock.agentId === inspectedAgent.id && lock.status === 'denied') : []),
    [inspectedAgent, locks],
  )
  const agentMailCounts = useMemo(() => {
    const counts = new Map<string, { sent: number; received: number }>()
    for (const agent of agents) counts.set(agent.id, { sent: 0, received: 0 })
    for (const message of messages) {
      const sent = counts.get(message.fromAgentId)
      if (sent) sent.sent += 1
      const received = counts.get(message.toAgentId)
      if (received) received.received += 1
    }
    return counts
  }, [agents, messages])
  const worktree = inspectedAgent?.worktreeBranch && inspectedAgent.worktreePath !== run?.baseCwd ? worktreeStats.get(inspectedAgent.worktreePath) : undefined
  const completed = tasks.filter((task) => task.status === 'completed').length
  const undelivered = messages.filter((message) => !message.deliveredAt).length
  const unansweredReplies = messages.filter((message) => message.replyRequired && !message.resolvedAt)
  const selectedSignals = run ? signals.get(run.id) : undefined
  const staleAgents = selectedSignals?.stale ?? []
  const openDecisions = tasks.flatMap((task) => task.receipt?.needsDecision ?? []).filter((decision) => decision.status === 'open')
  const providerSummary = PROVIDERS.map((provider) => ({ provider, count: fleet.providers.get(provider) ?? 0 }))
  const inspectedAgentIndex = inspectedAgent ? agents.findIndex((agent) => agent.id === inspectedAgent.id) : -1
  const topologyAgentIndex = inspectedAgent ? topologyAgents.findIndex((agent) => agent.id === inspectedAgent.id) : -1
  const inspectedStale = inspectedAgent && staleAgents.includes(inspectedAgent)
  // "external:<agentId>" is a synthetic id with no transcript behind it. Saying
  // so once is the useful part; echoing the raw id only pushed the line past the
  // pane width so it truncated mid-token ("external:external-").
  const inspectedSessionIdentity = inspectedAgent?.sessionId.startsWith('external:')
    ? 'no readable transcript · external MCP participant'
    : (inspectedAgent?.sessionId ?? 'no session')
  const inspectedMailSent = inspectedAgent ? inspectedMessages.filter((message) => message.fromAgentId === inspectedAgent.id).length : 0
  const inspectedMailReceived = inspectedMessages.length - inspectedMailSent
  const inspectedCompletedTasks = inspectedTasks.filter((task) => task.status === 'completed')
  const inspectedActiveTasks = inspectedTasks.filter((task) => task.status !== 'completed' && task.status !== 'cancelled')
  const inspectedBlockedReason = agentErrorEvent?.detail ?? agentErrorEvent?.summary ?? (inspectedTask ? taskBlockReasonById.get(inspectedTask.id) : undefined)
  const recentInspectedMessages = inspectedMessages.slice(-6).reverse()
  const compactInspectedMessage = recentInspectedMessages[0]
    ? (() => {
        const message = recentInspectedMessages[0]
        const outbound = message.fromAgentId === inspectedAgent?.id
        const counterpartyId = outbound ? message.toAgentId : message.fromAgentId
        const counterparty = agentsById.get(counterpartyId)?.name ?? counterpartyId
        const marker = message.replyRequired ? (message.resolvedAt ? ` ${icons.g('✓')}` : ` ${icons.g('?')}`) : ''
        return `${outbound ? '→' : '←'} ${counterparty}  ${message.kind}${marker}`
      })()
    : null
  // Report where agents ACTUALLY work, not just the run flag: a run created
  // with worktrees enabled can still be staffed by `--shared` workers that all
  // sit in one checkout, and labelling that "isolated checkouts" sends an
  // engineer debugging a cross-lane conflict down the wrong path.
  const checkoutIsShared =
    run?.useWorktrees === false ||
    (() => {
      const seen = new Set<string>()
      return agents.some((agent) => {
        const dir = agent.worktreePath.replace(/\/+$/, '')
        if (!dir) return false
        if (seen.has(dir)) return true
        seen.add(dir)
        return false
      })
    })()
  const workspace = run?.baseCwd.split('/').filter(Boolean).at(-1) ?? '—'
  const branch = agents.find((agent) => agent.role === 'lead')?.worktreeBranch
  const runElapsed = run ? elapsed(run.createdAt, ['completed', 'failed', 'stopped'].includes(run.status) ? run.updatedAt : now) : '—'
  const runSeconds = run
    ? Math.max(
        1,
        Math.floor(
          (new Date(['completed', 'failed', 'stopped'].includes(run.status) ? run.updatedAt : now).getTime() - new Date(run.createdAt).getTime()) / 1000,
        ),
      )
    : 1
  const eventsPerMinute = events.length > 0 ? (events.length / runSeconds) * 60 : 0
  const activeTasks = tasks.filter((task) => ACTIVE_TASKS.has(task.status)).length
  const blockedTasks = tasks.filter((task) => task.status === 'blocked' || task.status === 'failed').length
  const canRerunTask = blockedTasks > 0 && run !== null && !['completed', 'failed', 'stopped'].includes(run.status)
  const assignedTasks = tasks.filter((task) => task.ownerAgentId).length
  const activeLocks = locks.filter((lock) => lock.status === 'active').length
  const lastActivityAge = events.length > 0 ? age(events.at(-1)?.timestamp, now) : '—'
  const topologyLabel =
    rightW < 42 ? ` TOPOLOGY · ${agents.length} agents ` : ` TOPOLOGY · ${agents.length} agents · ${snapshot?.messages.length ?? 0} messages `
  // Split the inspector's remaining rows between the mail log and the topology
  // tree instead of hard-coding both. The topology only needs one row per agent,
  // so on a small roster the leftover rows go to mail exchanges — previously
  // they were left blank while the mail log was clipped to a single line.
  // `height` includes the inspector's top/bottom border. Inside it, fixed rows
  // are: header(2), agent/session/state/tasks/locks(5), mail header(1), and
  // topology header(1), plus optional detail rows. Reserve a compact mail row
  // before giving the remainder to topology so the sum can never exceed the
  // actual inner height.
  const inspectorContentRows = Math.max(inspectorH - 2, 0)
  const compactInspector = inspectorH < 17
  const showCompactLocks = selectedLocks.length > 0 || inspectedDeniedLocks.length > 0
  // Compact: header(2), agent/state/tasks/locks(4), topology header(1).
  // Session and the verbose mail heading are omitted; one combined mail row is
  // budgeted below. Expanded mode retains the complete nine-row fixed set.
  const inspectorFixedRows = (compactInspector ? 6 + (showCompactLocks ? 1 : 0) : 9 + (showInspectorDetails ? 1 : 0)) + (inspectedBlockedReason ? 1 : 0)
  const inspectorFreeRows = Math.max(inspectorContentRows - inspectorFixedRows, 0)
  const compactMailRows = compactInspector ? 1 : 0
  const topologyRows = Math.min(topologyAgents.length, Math.max(inspectorFreeRows - compactMailRows, 0))
  const inspectorMailRows = compactInspector ? compactMailRows : Math.min(recentInspectedMessages.length, Math.max(inspectorFreeRows - topologyRows, 0))
  const selectedEventAgent = selectedEvent ? agentsById.get(selectedEvent.agentId) : undefined
  const selectedEventMessage = selectedEvent ? messageMetaByEvent.get(selectedEvent) : undefined
  const selectedEventBody = selectedEventMessage?.body ?? selectedEvent?.detail ?? selectedEvent?.summary ?? 'No detail'
  const detailWidth = Math.max(rightW - 5, 8)
  const detailBodyLines = useMemo(() => wrapPadded(selectedEventBody, detailWidth), [selectedEventBody, detailWidth])
  const contextualKeys =
    section === 'overview'
      ? run
        ? 'j/k workflow · enter board · [/] switch run'
        : 'n create first workflow'
      : section === 'tasks'
        ? `j/k task${selectedTask?.ownerAgentId ? ' · ↵ transcript' : ''} · / filter${selectedTaskPlanState === 'awaiting' ? ' · a approve · R reject' : selectedTask && (selectedTask.status === 'blocked' || selectedTask.status === 'failed') ? ' · R rerun' : ''} · f fail · m ${selectedTask?.ownerAgentId ? 'owner' : 'lead'}`
        : section === 'team'
          ? `j/k agent${inspectedAgent ? ` · ↵ transcript · x interrupt${run?.useWorktrees === false ? '' : ' · w merge'} · m message${STUCK_AGENT_STATUSES.has(inspectedAgent.status) ? ' · R rerun' : ''}` : ''}`
          : `j/k event${selectedEventAgent ? ' · ↵ transcript' : ''} · PgUp/PgDn detail · g tail · / filter · m ${selectedEventAgent ? 'event agent' : 'lead'}`
  const globalKeys =
    innerW >= 154
      ? `O watch run · 1-4 focus · tab next · click/wheel · G changes · n new · M broadcast · s stop · D delete${run?.useWorktrees === false ? '' : ' · c cleanup'}${canCopyJoinCommand ? ' · i join cmd' : ''} · r refresh · q close`
      : 'G changes · 1-4 focus · O watch run · tab · n new · M all · s stop · r refresh · q close'
  const footerText = single ? `${zoom ? 'z restore' : '1-4 focus'} · ${contextualKeys} · n new · q close` : `${contextualKeys} · z zoom · ${globalKeys}`
  const promptHint =
    run?.status === 'blocked' && run.resumeCapsule?.nextAction
      ? fit(`NEXT · ${run.resumeCapsule.nextAction}`, innerW - 2)
      : canRerunTask
        ? 'R rerun failed/blocked · M broadcast · m message focused agent'
        : 'Message the current context… · M broadcast · m message focused agent'
  const task = selectedTask
  const receipt = task?.receipt
  const owner = task?.ownerAgentId ? agentsById.get(task.ownerAgentId) : null
  const taskInfo = task
    ? [
        [theme.text, `${task.title} · ${task.status} · ${owner?.name ?? 'unassigned'}`],
        [theme.amber, selectedTaskPlanState === 'awaiting' ? 'Plan awaiting approval · a approve · R reject' : ''],
        [theme.red, taskBlockReasonById.has(task.id) ? `Last blocker · ${taskBlockReasonById.get(task.id)}` : ''],
        [theme.amber, taskLockContentionById.get(task.id)?.join(' · ')],
        ...locks.filter((lock) => lock.taskId === task.id && lock.status === 'active').map((lock) => [theme.cyan, `Lock · ${lock.mode} · ${lock.path}`]),
        ...(receipt?.needsDecision ?? []).filter((d) => d.status === 'open').map((d) => [theme.amber, `Decision · ${d.question}`]),
        [theme.muted, task.resultSummary || task.prompt],
        [theme.muted, task.requestedModel ? `Requested · ${task.requestedProvider ?? owner?.provider ?? '—'} / ${task.requestedModel}` : ''],
        [theme.cyan, task.paths.length ? `Scope · ${task.paths.join(', ')}` : ''],
        [
          theme.muted,
          task.blockedBy.length ? `Depends on · ${task.blockedBy.map((id) => id + ' (' + (taskById.get(id)?.status ?? 'missing') + ')').join(', ')}` : '',
        ],
        [theme.muted, taskDependentsById.has(task.id) ? `Unlocks · ${taskDependentsById.get(task.id)?.join(', ')}` : ''],
        [theme.muted, task.verifyCommands?.length ? `Checks · ${task.verifyCommands.join(' · ')}` : ''],
        [
          theme.cyan,
          receipt
            ? `Receipt · ${receipt.actualProvider} / ${receipt.actualModel ?? 'unknown model'} · ${receipt.provenance} · ${receipt.usage?.totalTokens ?? '—'} tokens`
            : '',
        ],
        [theme.muted, receipt?.filesChanged.length ? `Changed · ${receipt.filesChanged.join(', ')}` : ''],
        ...(receipt?.verification ?? []).map((check) => [
          check.passed ? theme.green : theme.red,
          `${check.passed ? 'PASS' : 'FAIL'} · ${check.command} ${check.summary ?? ''}`,
        ]),
        [theme.muted, task.resultDetail],
        [theme.muted, task.resultSummary ? task.prompt : ''],
      ]
    : []
  const pendingMail = new Map<string, { count: number; latest: ProtocolRunSnapshot['messages'][number] }>()
  for (const message of messages) {
    if (message.deliveredAt) continue
    const previous = pendingMail.get(message.toAgentId)
    pendingMail.set(message.toAgentId, {
      count: (previous?.count ?? 0) + 1,
      latest: previous && previous.latest.createdAt > message.createdAt ? previous.latest : message,
    })
  }
  const flaggedAgents = agents.filter((agent) => staleAgents.includes(agent) || pendingMail.has(agent.id) || ['blocked', 'failed'].includes(agent.status))
  const runInfo = run
    ? [
        [theme.cyan, `RUN · ${run.id} · ${run.status} · ${run.autonomy} autonomy`],
        [theme.amber, run.resumeCapsule?.nextAction ? `Next · ${run.resumeCapsule.nextAction}` : ''],
        ...unansweredReplies.map((message) => [
          theme.amber,
          `Reply due · ${agentsById.get(message.fromAgentId)?.name ?? message.fromAgentId} → ${agentsById.get(message.toAgentId)?.name ?? message.toAgentId} · ${message.body}`,
        ]),
        ...openDecisions.map((decision) => [theme.amber, `Decision · ${decision.question}`]),
        [
          theme.muted,
          run.budget
            ? `Limits · ${run.budget.maxTokens ?? '—'} tokens · ${run.budget.maxDurationMinutes ?? '—'} minutes · ${run.budget.maxCostUsd ?? '—'} USD`
            : '',
        ],
        [theme.cyan, run.acceptanceContract?.userVisibleAcceptance.length ? `Acceptance · ${run.acceptanceContract.userVisibleAcceptance.join(' · ')}` : ''],
        [theme.text, run.summary || run.prompt],
        [theme.muted, run.summary ? run.prompt : ''],
        [
          theme.muted,
          `Review · ${run.requireReview ? run.review.status : 'optional'} · ${run.requirePlanApproval ? 'plan approval required' : 'automatic plans'} · ${run.requireReceipts ? 'receipts required' : 'optional receipts'}`,
        ],
        [theme.muted, run.gateCommand ? `Gate · ${run.gateCommand}` : ''],
      ]
    : []
  const alerts = selectedSignals?.issues ?? []
  const hasRunAttention = selectedSignals?.attention
  const metrics = [
    { icon: icons.nerd ? icons.icon('tasks', '◇') : '◇', label: 'WORKFLOWS', value: runs.length, tone: theme.cyan },
    { icon: '♧', label: 'AGENTS', value: fleet.agents, tone: theme.violet },
    { icon: '∿', label: 'WORKING', value: fleet.working, tone: theme.green },
    { icon: '◷', label: 'QUEUED', value: fleet.queued, tone: theme.amber },
    { icon: '!', label: 'RUNS TO CHECK', value: attentionRuns, tone: attentionRuns > 0 ? theme.amber : theme.dim },
  ]

  return (
    <box
      {...popoverRootProps(docked, { top: popTop, left: popLeft, width: popW, height: popH }, 70)}
      // borderStyle alone turns a border on, so a docked popover passes none.
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border })}
      backgroundColor={theme.surface}
      flexDirection="column"
    >
      {!docked && onDetach ? <PopoverDetachButton theme={theme} onPress={onDetach} /> : null}
      <box height={headerH} paddingX={1} flexShrink={0}>
        <box height={1} flexDirection="row" overflow="hidden">
          <text fg={theme.cyan} wrapMode="none">
            AGENT CONTROL CENTER
          </text>
          <text
            fg={theme.text}
            wrapMode="none"
          >{`   ${fit(workspace, 20)}${branch ? ' / ' + fit(branch, 18) : ''}   ·   ${run?.status.toUpperCase() ?? '—'}   ${runElapsed}   ·   ${checkoutIsShared ? 'shared checkout' : 'isolated checkouts'}${busy ? ' · refreshing' : ''}`}</text>
          <box flexGrow={1} />
          {showProviderCounts
            ? providerSummary.map(({ provider, count }) => (
                <text key={provider} fg={count ? getProviderAccent(provider) : theme.dim} wrapMode="none">{`  ${provider.toUpperCase()} ${count}`}</text>
              ))
            : null}
        </box>
        <box height={1} flexDirection="row" overflow="hidden">
          <text fg={hasRunAttention ? theme.amber : theme.green} wrapMode="none">
            {loadError ??
              (!run ? (runs.length ? 'Loading run…' : 'No run selected') : hasRunAttention ? 'RUN ATTENTION' : alerts.length ? 'RUN HISTORY' : 'RUN CLEAR')}
          </text>
          {alerts.map(([value, label]) => (
            <text key={label} fg={value ? theme.amber : theme.dim} wrapMode="none">{`  ${label} ${value}`}</text>
          ))}
          {innerW >= 145 && run ? (
            <text
              fg={theme.muted}
              wrapMode="none"
            >{`   │   #${shortRunId(run.id)} · ${run.autonomy} autonomy · ${run.requireReview ? run.review.status + ' review' : 'review optional'}`}</text>
          ) : null}
        </box>
      </box>
      <box height={metricsH} flexShrink={0} paddingX={1} backgroundColor={theme.surface2} flexDirection="row" justifyContent="space-between" overflow="hidden">
        {single
          ? (['overview', 'tasks', 'team', 'events'] as const).map((key, i) => (
              <text
                key={key}
                onMouseUp={() => onFocusSection?.(key)}
                fg={section === key ? theme.cyan : theme.muted}
              >{`${i + 1} ${['Runs', 'Board', 'Team', 'Feed'][i]}`}</text>
            ))
          : metrics.map((metric) => <text key={metric.label} fg={metric.tone} wrapMode="none">{`${metric.icon} ${metric.label}  ${metric.value}`}</text>)}
      </box>
      <box height={bodyH} minHeight={0} flexDirection="row" overflow="hidden">
        {showList ? (
          <box
            width={leftW}
            height={bodyH}
            marginRight={single ? 0 : 1}
            paddingX={1}
            border
            borderStyle="single"
            borderColor={section === 'overview' ? theme.cyan : theme.muted}
            flexDirection="column"
            overflow="hidden"
            onMouseUp={() => onFocusSection?.('overview')}
          >
            <box
              height={2}
              border={['bottom']}
              borderStyle="single"
              borderColor={section === 'overview' ? theme.cyan : theme.border}
              backgroundColor={section === 'overview' ? theme.surface3 : theme.surface}
              flexDirection="row"
              alignItems="center"
            >
              <text fg={section === 'overview' ? theme.cyan : theme.text} wrapMode="none">{`[1] WORKFLOWS  ${runs.length}`}</text>
              <box flexGrow={1} />
              <text fg={theme.dim} wrapMode="none">
                {leftW >= 39 ? 'DONE  AGE' : 'AGE'}
              </text>
            </box>
            <scrollbox ref={listRef} flexGrow={1} minHeight={1} scrollbarOptions={scrollbars}>
              {runs.length === 0 ? (
                <text fg={loadError ? theme.red : theme.dim} wrapMode="none">
                  {fit(loadError ?? 'No workflows. Press n to start one.', leftW - 2)}
                </text>
              ) : (
                groupedRuns
                  .filter((group) => group.runs.length > 0)
                  .map((group, groupIndex) => (
                    <box key={group.label} flexDirection="column">
                      {groupIndex > 0 ? (
                        <text fg={theme.border} wrapMode="none">
                          {'─'.repeat(Math.max(leftW - 2, 1))}
                        </text>
                      ) : null}
                      <text fg={group.label === 'NEEDS ATTENTION' ? theme.amber : theme.cyan} wrapMode="none">{`${group.label} · ${group.runs.length}`}</text>
                      {group.runs.map((entry) => {
                        const selected = entry.id === runId
                        const entrySnapshot = snapshotsById.get(entry.id)
                        const entryTasks = entrySnapshot?.tasks ?? []
                        const entryDone = entryTasks.filter((task) => task.status === 'completed').length
                        const progress = `${entryTasks.length ? entryDone + '/' + entryTasks.length : '—'} ${age(entry.updatedAt, now)}`
                        const health = signals.get(entry.id)
                        const issue = health?.attention ? health.issues[0] : undefined
                        const tone = health?.attention ? theme.amber : entrySnapshot ? workflowTone(entry, theme) : theme.dim
                        const providerNames = entrySnapshot?.agents.length
                          ? entrySnapshot.agents.map((agent) => agent.provider.toUpperCase())
                          : [entry.provider.toUpperCase()]
                        return (
                          <box
                            key={entry.id}
                            ref={selected ? runRow : undefined}
                            height={2}
                            flexShrink={0}
                            backgroundColor={selected && section === 'overview' ? theme.cyan : selected ? theme.surface3 : theme.surface}
                            flexDirection="column"
                            onMouseUp={() => {
                              onFocusSection?.('overview')
                              onSelectRun?.(entry.id)
                            }}
                          >
                            <box height={1} flexDirection="row">
                              <text fg={selected && section === 'overview' ? theme.surface : tone} wrapMode="none">
                                {selected ? `${icons.g('▶')} ` : health?.attention ? '! ' : `${icons.g('●')} `}
                              </text>
                              <text fg={selected && section === 'overview' ? theme.surface : theme.muted} wrapMode="none">
                                {fit(titles.get(entry.id) ?? entry.id, Math.max(leftW - progress.length - 8, 1))}
                              </text>
                              <box flexGrow={1} />
                              <text fg={selected && section === 'overview' ? theme.surface : theme.dim} wrapMode="none">
                                {progress}
                              </text>
                            </box>
                            <text fg={selected && section === 'overview' ? theme.surface : issue ? theme.amber : theme.dim} wrapMode="none">
                              {fit(`  ${issue ? issue.join(' ') + ' · ' : ''}${entry.status} · ${[...new Set(providerNames)].join(' ')}`, leftW - 5)}
                            </text>
                          </box>
                        )
                      })}
                    </box>
                  ))
              )}
            </scrollbox>
            <box height={3} flexShrink={0} border={['top']} borderStyle="single" borderColor={theme.border} flexDirection="column">
              <text fg={theme.dim} wrapMode="none">
                {fit(`${runs.length} workflows · ${fleet.agents} agents`, leftW - 2)}
              </text>
              <text fg={section === 'overview' ? theme.cyan : theme.dim} wrapMode="none">
                {'1 focus · j/k select · [/] switch'}
              </text>
            </box>
          </box>
        ) : null}

        {showBoard ? (
          <box
            width={centerW}
            height={bodyH}
            marginRight={single ? 0 : 1}
            paddingX={1}
            border
            borderStyle="single"
            borderColor={section === 'tasks' ? theme.cyan : theme.muted}
            flexDirection="column"
            overflow="hidden"
            onMouseUp={() => onFocusSection?.('tasks')}
          >
            <box
              height={2}
              border={['bottom']}
              borderStyle="single"
              borderColor={section === 'tasks' ? theme.cyan : theme.border}
              backgroundColor={section === 'tasks' ? theme.surface3 : theme.surface}
              flexDirection="row"
              alignItems="center"
            >
              <text
                fg={section === 'tasks' ? theme.cyan : theme.text}
                wrapMode="none"
              >{`[2] WORK BOARD  ${run ? fit(titles.get(run.id) ?? runTitle(run), Math.max(centerW - 34, 12)) : '—'}`}</text>
              <box flexGrow={1} />
              <text fg={theme.dim} wrapMode="none">{`[${completed}/${tasks.length} done]`}</text>
            </box>
            <box height={1} flexShrink={0} flexDirection="row" justifyContent="space-between">
              {taskCounts.map(({ filter, count }) => (
                <text
                  key={filter}
                  fg={taskFilter === filter ? theme.cyan : theme.dim}
                  bg={taskFilter === filter ? theme.surface3 : theme.surface}
                  wrapMode="none"
                  onMouseUp={() => onTaskFilter(filter)}
                >
                  {`${centerW < 46 && filter === 'attention' ? 'ALERTS' : filter.toUpperCase()} ${count}`}
                </text>
              ))}
            </box>
            {showTaskColumns ? (
              <box height={2} border={['bottom']} borderStyle="single" borderColor={theme.border} flexDirection="row" alignItems="center">
                <text fg={theme.dim} wrapMode="none">
                  {'STAGE    TASK'}
                </text>
                <box flexGrow={1} />
                <text fg={theme.dim} wrapMode="none">
                  {'ASSIGNED     ELAPSED   STATE'}
                </text>
              </box>
            ) : null}
            <scrollbox ref={boardRef} flexGrow={1} minHeight={1} scrollbarOptions={scrollbars}>
              {!filteredTasks.length ? <text fg={theme.dim}>{tasks.length ? 'No tasks match this filter' : 'No tasks yet'}</text> : null}
              {(['queued', 'active', 'verify'] as const).map((stage) => {
                const stageTasks = stagedTasks[stage]
                if (!stageTasks.length) return null
                return (
                  <box key={stage} flexDirection="column">
                    <text
                      fg={stage === 'active' ? theme.green : stage === 'verify' ? theme.violet : theme.cyan}
                      wrapMode="none"
                    >{`${stage.toUpperCase()}  (${stageTasks.length})`}</text>
                    {stageTasks.map((task, taskIndex) => {
                      const owner = task.ownerAgentId ? agentsById.get(task.ownerAgentId) : null
                      const selected = selectedTask?.id === task.id
                      const isLast = taskIndex === stageTasks.length - 1
                      const branch = isLast ? '└─' : '├─'
                      const continuation = isLast ? '  ' : '│ '
                      const dependencies = task.blockedBy.map((id) => `${id}:${taskById.get(id)?.status ?? 'missing'}`)
                      const dependents = taskDependentsById.get(task.id) ?? []
                      const blockReason = taskBlockReasonById.get(task.id)
                      const lockContention = taskLockContentionById.get(task.id) ?? []
                      const taskDetail = [
                        task.id,
                        blockReason ? `blocked: ${blockReason}` : '',
                        lockContention.length > 0 ? `locks: ${lockContention.join(',')}` : '',
                        dependencies.length > 0 ? `← ${dependencies.join(',')}` : '',
                        dependents.length > 0 ? `→ ${dependents.join(',')}` : '',
                        owner?.provider.toUpperCase(),
                        task.paths[0] ?? task.resultSummary ?? task.prompt.split('\n')[0],
                        task.roleName ? `role: ${task.roleName}` : '',
                        `seat: ${task.seat}`,
                        task.requestedModel ? `requested: ${task.requestedProvider ?? owner?.provider ?? 'provider'}/${task.requestedModel}` : '',
                        task.receipt?.actualModel ? `actual: ${task.receipt.actualProvider}/${task.receipt.actualModel}` : '',
                        task.receipt
                          ? `receipt: ${task.receipt.provenance}${task.receipt.usage?.totalTokens !== undefined ? ` · ${task.receipt.usage.totalTokens} tok` : ''}`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')
                      return (
                        <box
                          key={task.id}
                          ref={selected ? taskRow : undefined}
                          height={2}
                          flexShrink={0}
                          backgroundColor={selected && section === 'tasks' ? theme.cyan : selected ? theme.surface3 : theme.surface}
                          flexDirection="column"
                          onMouseUp={() => {
                            onFocusSection?.('tasks')
                            if (selected && section === 'tasks') onActivateSelection?.('tasks')
                            else onSelectTask?.(task.id)
                          }}
                        >
                          <box height={1} flexDirection="row" overflow="hidden">
                            <text fg={selected && section === 'tasks' ? theme.surface : theme.dim} wrapMode="none">{`${branch} `}</text>
                            <text fg={selected && section === 'tasks' ? theme.surface : taskTone(task, theme)} wrapMode="none">{`${taskMarker(task)} `}</text>
                            <text fg={selected && section === 'tasks' ? theme.surface : theme.muted} wrapMode="none">
                              {fit(task.title, Math.max(centerW - (showTaskColumns ? 44 : 26), 8))}
                            </text>
                            <box flexGrow={1} />
                            <text fg={selected && section === 'tasks' ? theme.surface : owner ? getProviderAccent(owner.provider) : theme.dim} wrapMode="none">
                              {fit(owner?.name ?? 'unassigned', showTaskColumns ? 12 : 8).padEnd(showTaskColumns ? 12 : 8)}
                            </text>
                            <text
                              fg={selected && section === 'tasks' ? theme.surface : theme.dim}
                              wrapMode="none"
                            >{` ${elapsed(task.createdAt, TERMINAL_TASKS.has(task.status) ? task.updatedAt : now).padStart(showTaskColumns ? 7 : 4)}${showTaskColumns ? '  ' : ''}`}</text>
                            {showTaskColumns ? (
                              <text fg={selected && section === 'tasks' ? theme.surface : taskTone(task, theme)} wrapMode="none">
                                {fit(task.status === 'in_progress' ? 'working' : task.status, 9).padEnd(9)}
                              </text>
                            ) : null}
                          </box>
                          <text
                            fg={selected && section === 'tasks' ? theme.surface : blockReason || lockContention.length > 0 ? theme.amber : theme.dim}
                            wrapMode="none"
                          >
                            {fit(`${continuation}    ${taskDetail}`, centerW - 4)}
                          </text>
                        </box>
                      )
                    })}
                  </box>
                )
              })}
            </scrollbox>
            {bodyH >= 14 ? (
              <box height={detailRows} flexShrink={0} backgroundColor={theme.surface2}>
                <text fg={theme.cyan} wrapMode="none">
                  {fit(` ${task ? 'TASK · ' + task.id : 'RUN DETAILS'}   ·   PgUp/PgDn`, centerW - 4)}
                </text>
                <scrollbox ref={taskDetailRef} flexGrow={1} minHeight={1} scrollbarOptions={scrollbars} paddingX={1}>
                  {taskInfo.map(([color, text], i) =>
                    text ? (
                      <text key={i} fg={color} wrapMode="word">
                        {text}
                      </text>
                    ) : null,
                  )}
                  {flaggedAgents.length && hasRunAttention ? (
                    <box marginTop={1} flexShrink={0}>
                      <text fg={theme.amber} wrapMode="none">
                        {fit('AGENTS TO CHECK  ·  select to inspect', centerW - 7)}
                      </text>
                      {flaggedAgents.map((agent) => {
                        const pending = pendingMail.get(agent.id)
                        const count = pending?.count ?? 0
                        const assignment =
                          agent.taskId ||
                          tasks.find((item) => item.ownerAgentId === agent.id && ACTIVE_TASKS.has(item.status))?.id ||
                          (agent.role === agent.name ? '' : agent.role)
                        return (
                          <box
                            key={agent.id}
                            flexShrink={0}
                            onMouseUp={(event) => {
                              event.stopPropagation()
                              onSelectAgent?.(agent.id)
                              onFocusSection?.('team')
                            }}
                          >
                            <box flexDirection="row" height={1}>
                              <text fg={theme.cyan} wrapMode="none">
                                {fit(agent.name, 13).padEnd(14)}
                              </text>
                              <text fg={theme.muted} wrapMode="none">
                                {fit(
                                  [contactLabel(agent, now), count ? count + ' undelivered' : '', assignment, agent.provider.toUpperCase()]
                                    .filter(Boolean)
                                    .join(' · '),
                                  centerW - 21,
                                )}
                              </text>
                            </box>
                            {pending && centerW >= 58 ? (
                              <text fg={theme.dim} wrapMode="none">
                                {fit(
                                  `  ↳ ${pending.latest.kind} · ${age(pending.latest.createdAt, now)} ago · ${pending.latest.body.replace(/\s+/g, ' ')}`,
                                  centerW - 7,
                                )}
                              </text>
                            ) : null}
                          </box>
                        )
                      })}
                    </box>
                  ) : null}
                  <box flexShrink={0} marginTop={1}>
                    {runInfo.map(([color, text], i) =>
                      text ? (
                        <text key={i} fg={color} wrapMode="word">
                          {text}
                        </text>
                      ) : null,
                    )}
                  </box>
                </scrollbox>
              </box>
            ) : null}
            <box height={showTaskColumns ? 3 : 2} flexShrink={0}>
              <text fg={blockedTasks ? theme.amber : theme.muted} wrapMode="none">
                {fit(`RUN STATE · ${activeTasks} active · ${blockedTasks} blocked/failed · ${undelivered} undelivered`, centerW - 4)}
              </text>
              <text fg={theme.muted} wrapMode="none">
                {fit(`OWNERSHIP · ${assignedTasks}/${tasks.length} assigned · ${activeLocks} locks · last ${lastActivityAge} ago`, centerW - 4)}
              </text>
              {showTaskColumns ? (
                <text fg={theme.cyan} wrapMode="none">
                  {fit(`THROUGHPUT (events/min) · avg ${eventsPerMinute.toFixed(1)}  ${activitySparkline(events, Math.max(centerW - 44, 6))}`, centerW - 4)}
                </text>
              ) : null}
            </box>
          </box>
        ) : null}

        {!single || section === 'team' || section === 'events' ? (
          <box width={rightW} height={bodyH} flexDirection="column" overflow="hidden">
            {!single || section === 'team' ? (
              <box
                height={inspectorH}
                paddingX={1}
                border
                borderStyle="single"
                borderColor={section === 'team' ? theme.cyan : theme.muted}
                flexDirection="column"
                overflow="hidden"
                onMouseUp={() => onFocusSection?.('team')}
                onMouseScroll={(event) => onScrollSection?.('team', event.scroll?.direction === 'up' ? -1 : 1)}
              >
                <box
                  height={2}
                  flexShrink={0}
                  border={['bottom']}
                  borderStyle="single"
                  borderColor={section === 'team' ? theme.cyan : theme.border}
                  backgroundColor={section === 'team' ? theme.surface3 : theme.surface}
                  flexDirection="row"
                  alignItems="center"
                >
                  <text fg={section === 'team' ? theme.cyan : theme.text} wrapMode="none">
                    [3] AGENT INSPECTOR
                  </text>
                  <box flexGrow={1} />
                  <text fg={theme.dim} wrapMode="none">{`[${Math.max(inspectedAgentIndex + 1, 0)}/${agents.length}]`}</text>
                </box>
                {inspectedAgent ? (
                  <>
                    <box height={1} flexShrink={0} flexDirection="row" overflow="hidden">
                      <box width={10} flexShrink={0}>
                        <text fg={theme.dim} wrapMode="none">
                          Agent:
                        </text>
                      </box>
                      <box flexGrow={1} minWidth={0} overflow="hidden">
                        <text fg={getProviderAccent(inspectedAgent.provider)} wrapMode="none">
                          {fit(`${inspectedAgent.name} · ${String(inspectedAgent.provider).toUpperCase()} · ${inspectedAgent.role}`, rightW - 14)}
                        </text>
                      </box>
                    </box>
                    {!compactInspector ? (
                      <box height={1} flexShrink={0} flexDirection="row" overflow="hidden">
                        <box width={10} flexShrink={0}>
                          <text fg={theme.dim} wrapMode="none">
                            Session:
                          </text>
                        </box>
                        <box flexGrow={1} minWidth={0} overflow="hidden">
                          <text fg={inspectedAgent.sessionId.startsWith('external:') ? theme.amber : theme.muted} wrapMode="none">
                            {fit(`${inspectedSessionIdentity} · ${inspectedAgent.client?.name ?? 'managed'}`, rightW - 14)}
                          </text>
                        </box>
                      </box>
                    ) : null}
                    <box height={1} flexShrink={0} flexDirection="row" overflow="hidden">
                      <box width={10} flexShrink={0}>
                        <text fg={theme.dim} wrapMode="none">
                          State:
                        </text>
                      </box>
                      <box flexGrow={1} minWidth={0} overflow="hidden">
                        <text fg={inspectedStale ? theme.amber : inspectedAgent.turnActive ? theme.green : theme.cyan} wrapMode="none">
                          {fit(
                            `${inspectedAgent.status}${inspectedStale ? ' (last)' : ''} · ${contactLabel(inspectedAgent, now)}${inspectedAgent.progressEvidence ? ' · ' + inspectedAgent.progressEvidence.signal.replace(/_/g, ' ') : ''}`,
                            rightW - 14,
                          )}
                        </text>
                      </box>
                    </box>
                    <box height={1} flexShrink={0} flexDirection="row" overflow="hidden">
                      <box width={10} flexShrink={0}>
                        <text fg={theme.dim} wrapMode="none">
                          Tasks:
                        </text>
                      </box>
                      <box flexGrow={1} minWidth={0} overflow="hidden">
                        <text fg={theme.text} wrapMode="none">
                          {fit(
                            `claimed ${inspectedActiveTasks.map((task) => task.id).join(',') || '—'} · completed ${inspectedCompletedTasks.map((task) => task.id).join(',') || '—'}`,
                            rightW - 14,
                          )}
                        </text>
                      </box>
                    </box>
                    {!compactInspector || showCompactLocks ? (
                      <box height={1} flexShrink={0} flexDirection="row" overflow="hidden">
                        <box width={10} flexShrink={0}>
                          <text fg={theme.dim} wrapMode="none">
                            Locks:
                          </text>
                        </box>
                        <box flexGrow={1} minWidth={0} overflow="hidden">
                          <text fg={inspectedDeniedLocks.length > 0 ? theme.amber : selectedLocks.length > 0 ? theme.cyan : theme.muted} wrapMode="none">
                            {fit(
                              `held ${selectedLocks.map((lock) => lock.path).join(',') || '—'} · denied ${inspectedDeniedLocks.map((lock) => lock.path).join(',') || '—'}`,
                              rightW - 14,
                            )}
                          </text>
                        </box>
                      </box>
                    ) : null}
                    {inspectedBlockedReason ? (
                      <box height={1} flexShrink={0} flexDirection="row" overflow="hidden">
                        <box width={10} flexShrink={0}>
                          <text fg={theme.red} wrapMode="none">
                            Blocker:
                          </text>
                        </box>
                        <box flexGrow={1} minWidth={0} overflow="hidden">
                          <text fg={theme.red} wrapMode="none">
                            {fit(inspectedBlockedReason, rightW - 14)}
                          </text>
                        </box>
                      </box>
                    ) : null}
                    {showInspectorDetails ? (
                      <box height={1} flexShrink={0} flexDirection="row" overflow="hidden">
                        <box width={10} flexShrink={0}>
                          <text fg={theme.dim} wrapMode="none">
                            Checkout:
                          </text>
                        </box>
                        <box flexGrow={1} minWidth={0} overflow="hidden">
                          <text fg={theme.muted} wrapMode="none">
                            {fit(
                              `${inspectedAgent.worktreeBranch || 'branch unknown'} · ${worktree ? `${worktree.dirtyFiles} dirty, ${worktree.aheadCommits} ahead` : inspectedAgent.worktreePath === run?.baseCwd ? 'shared' : 'stats unavailable'} · ${latestAgentEvent?.type ?? 'idle'}`,
                              rightW - 14,
                            )}
                          </text>
                        </box>
                      </box>
                    ) : null}
                    {!compactInspector ? (
                      <box height={1} flexShrink={0} flexDirection="row" overflow="hidden">
                        <box width={10} flexShrink={0}>
                          <text fg={theme.violet} wrapMode="none">
                            {'MAIL  '}
                          </text>
                        </box>
                        <box flexGrow={1} minWidth={0} overflow="hidden">
                          <text fg={theme.muted} wrapMode="none">
                            {fit(`sent ${inspectedMailSent} · received ${inspectedMailReceived} · latest exchanges`, rightW - 14)}
                          </text>
                        </box>
                      </box>
                    ) : null}
                    {compactInspector ? (
                      <box height={1} flexShrink={0} overflow="hidden">
                        <text fg={theme.violet} wrapMode="none">
                          {fit(
                            compactInspectedMessage
                              ? `MAIL  ${compactInspectedMessage}`
                              : `MAIL  sent ${inspectedMailSent} · received ${inspectedMailReceived}`,
                            rightW - 4,
                          )}
                        </text>
                      </box>
                    ) : (
                      recentInspectedMessages.slice(0, inspectorMailRows).map((message) => {
                        const outbound = message.fromAgentId === inspectedAgent.id
                        const counterpartyId = outbound ? message.toAgentId : message.fromAgentId
                        const counterparty = agentsById.get(counterpartyId)?.name ?? counterpartyId
                        return (
                          // Fixed-width columns with flexShrink={0}: inline spaces in a
                          // shrinking flex row get squeezed out once the content
                          // overflows, which ran the columns together as one word
                          // ("→control-ce…review_requestWork paused").
                          <box key={message.id} height={1} flexDirection="row" overflow="hidden">
                            <text flexShrink={0} fg={outbound ? theme.violet : theme.cyan} wrapMode="none">
                              {outbound ? '  → ' : '  ← '}
                            </text>
                            <box width={12} flexShrink={0} overflow="hidden">
                              <text fg={theme.text} wrapMode="none">
                                {fit(counterparty, 11)}
                              </text>
                            </box>
                            <box width={16} flexShrink={0} overflow="hidden">
                              <text fg={message.replyRequired && !message.resolvedAt ? theme.amber : theme.dim} wrapMode="none">
                                {fit(`${message.kind}${message.replyRequired ? (message.resolvedAt ? ' ✓' : ' ?') : ''}`, 15)}
                              </text>
                            </box>
                            <box flexGrow={1} minWidth={0} overflow="hidden">
                              <text fg={theme.muted} wrapMode="none">
                                {fit(message.body.replace(/\s+/g, ' ').trim(), Math.max(rightW - 36, 6))}
                              </text>
                            </box>
                          </box>
                        )
                      })
                    )}
                    <box height={1} flexShrink={0} flexDirection="row" overflow="hidden">
                      <text fg={theme.border} wrapMode="none">
                        {'─'}
                      </text>
                      <text fg={theme.cyan} wrapMode="none">
                        {topologyLabel}
                      </text>
                      <text fg={theme.border} wrapMode="none">
                        {'─'.repeat(Math.max(rightW - topologyLabel.length - 3, 1))}
                      </text>
                    </box>
                    {visibleWindow(topologyAgents, Math.max(topologyAgentIndex, 0), topologyRows).map((agent, index, visible) => {
                      const agentTask =
                        (agent.taskId ? taskById.get(agent.taskId) : undefined) ??
                        tasks.find((task) => task.ownerAgentId === agent.id && ACTIVE_TASKS.has(task.status)) ??
                        tasks.find((task) => task.ownerAgentId === agent.id)
                      const mail = agentMailCounts.get(agent.id) ?? { sent: 0, received: 0 }
                      const dependencies = agentTask?.blockedBy ?? []
                      const dependents = agentTask ? (taskDependentsById.get(agentTask.id) ?? []) : []
                      const unresponsive = staleAgents.includes(agent)
                      const branchGlyph = agent.role === 'lead' ? (icons.nerd ? icons.icon('agent', '◆') : '◆') : index === visible.length - 1 ? '└─' : '├─'
                      const edge = agentTask
                        ? `${agentTask.id}${dependencies.length > 0 ? ` ←${dependencies.join(',')}` : ''}${dependents.length > 0 ? ` →${dependents.join(',')}` : ''}`
                        : agent.role === 'lead'
                          ? run
                            ? runTitle(run)
                            : 'workflow'
                          : 'unassigned'
                      return (
                        <box
                          key={agent.id}
                          height={1}
                          flexShrink={0}
                          flexDirection="row"
                          overflow="hidden"
                          onMouseUp={() => {
                            onFocusSection?.('team')
                            if (agent.id === inspectedAgent.id && section === 'team') onActivateSelection?.('team')
                            else onSelectAgent?.(agent.id)
                          }}
                        >
                          <text
                            fg={agent.id === inspectedAgent.id ? theme.cyan : theme.dim}
                            wrapMode="none"
                          >{`${agent.id === inspectedAgent.id ? icons.g('▶') : ' '} ${branchGlyph} `}</text>
                          <box width={10} flexShrink={0} overflow="hidden">
                            <text fg={getProviderAccent(agent.provider)} wrapMode="none">
                              {fit(agent.name, 10)}
                            </text>
                          </box>
                          <text
                            fg={
                              unresponsive || agent.status === 'blocked' || agent.status === 'failed'
                                ? theme.amber
                                : agent.turnActive || agent.status === 'working'
                                  ? theme.green
                                  : theme.dim
                            }
                            wrapMode="none"
                          >{` ${unresponsive ? '!' : agent.turnActive || agent.status === 'working' ? '●' : '○'} `}</text>
                          {/* Mail sent and received. */}
                          <text fg={theme.violet} wrapMode="none">{`↑${mail.sent} ↓${mail.received} `}</text>
                          <text fg={theme.muted} wrapMode="none">
                            {fit(edge, Math.max(rightW - 29, 8))}
                          </text>
                        </box>
                      )
                    })}
                  </>
                ) : (
                  <text fg={theme.dim} wrapMode="none">
                    No agent selected
                  </text>
                )}
              </box>
            ) : null}

            {!single || section === 'events' ? (
              <box
                height={feedH}
                minHeight={0}
                paddingX={rightW < 42 ? 0 : 1}
                border
                borderStyle="single"
                borderColor={section === 'events' ? theme.cyan : theme.muted}
                flexDirection="column"
                overflow="hidden"
                onMouseUp={() => onFocusSection?.('events')}
                onMouseScroll={(event) => onScrollSection?.('events', event.scroll?.direction === 'up' ? -1 : 1)}
              >
                <box height={2} flexShrink={0} backgroundColor={section === 'events' ? theme.surface3 : theme.surface}>
                  <box height={1} flexDirection="row" justifyContent="space-between">
                    <text fg={section === 'events' ? theme.cyan : theme.text} wrapMode="none">
                      {rightW >= 56 && lastActivityAge !== '—' ? `[4] LIVE ACTIVITY · ${lastActivityAge} ago` : '[4] LIVE ACTIVITY'}
                    </text>
                    <text fg={theme.dim} wrapMode="none">{`${events.length} events · ${Math.max(selectedEventIndex + 1, 0)}/${filteredEvents.length}`}</text>
                  </box>
                  <box height={1} flexDirection="row" justifyContent="space-between">
                    {eventCounts.map(({ filter: value, count }) => (
                      <text
                        key={value}
                        fg={eventFilter === value ? theme.cyan : theme.dim}
                        wrapMode="none"
                        onMouseUp={() => {
                          onFocusSection?.('events')
                          onEventFilter?.(value)
                        }}
                      >
                        {`${rightW >= 52 ? value.toUpperCase() : value.slice(0, 3).toUpperCase()} ${count}`}
                      </text>
                    ))}
                  </box>
                </box>
                <box height={eventRows} flexShrink={0} minHeight={0} flexDirection="column" overflow="hidden">
                  {visibleEvents.length === 0 ? (
                    <text fg={theme.dim} wrapMode="none">
                      No activity yet
                    </text>
                  ) : (
                    visibleEvents.map((event, index) => {
                      const message = messageMetaByEvent.get(event)
                      const sender = agentsById.get(event.agentId)?.name ?? event.agentId
                      const recipient = message?.recipient ?? event.to
                      const pair = recipient ? `${sender}→${recipient}` : sender
                      // Sender→recipient is the whole of it. A `┌`/`│` used to lead a
                      // message row to bracket a run of mail between one pair, but
                      // most runs are a single row, where it was a stray corner.
                      const who = pair
                      // The reply marker outranks the kind: truncate the kind to keep
                      // "!?" (unanswered) visible, never `request…` which hides it.
                      const activityMarker = message?.replyRequired ? (message.unanswered ? ` ${icons.g('?')}` : ` ${icons.g('✓')}`) : ''
                      const activityKind = message ? message.kind : event.type
                      const activityWidth = showActivityColumns ? 14 : 10
                      const activityType = message?.unanswered
                        ? 'request ?'
                        : `${fit(activityKind, Math.max(activityWidth - activityMarker.length, 3))}${activityMarker}`
                      // The kind column already names the event, so repeating it here
                      // spent the widest column restating "agent.heartbeat" instead of
                      // showing what happened. Summary only — and when there is none,
                      // leave the cell empty rather than printing a dangling "·".
                      const activityDetail = `${message?.unanswered && message.recipient ? `→ ${message.recipient} ` : ''}${(event.summary ?? event.detail ?? '').replace(/\s+/g, ' ').trim()}`
                      const selected = selectedEvent === event
                      const focused = selected && section === 'events'
                      return (
                        <box
                          key={`${event.timestamp ?? index}:${index}`}
                          height={1}
                          backgroundColor={selected ? theme.surface3 : theme.surface}
                          flexDirection="row"
                          overflow="hidden"
                          // The feed is windowed, so the row index is not the index
                          // into filteredEvents — map back or clicks select the wrong
                          // event as soon as the list scrolls.
                          onMouseUp={() => {
                            onFocusSection?.('events')
                            if (selected && section === 'events') {
                              onActivateSelection?.('events')
                              return
                            }
                            const actualIndex = filteredEvents.indexOf(event)
                            if (actualIndex >= 0) onSelectEvent?.(actualIndex)
                          }}
                        >
                          {/* "● HH:MM:SS" is ten cells. Given nine, every row lost the last digit
                        of its seconds. */}
                          <box width={showActivityColumns ? 10 : 7} flexShrink={0} overflow="hidden">
                            <text
                              fg={message ? theme.cyan : eventTone(event, theme)}
                              wrapMode="none"
                            >{`${icons.g('●')} ${showActivityColumns ? clock(event.timestamp) : clock(event.timestamp).slice(3)}`}</text>
                          </box>
                          <box width={showActivityColumns ? 15 : 10} paddingLeft={1} overflow="hidden">
                            <text fg={message ? theme.violet : eventTone(event, theme)} wrapMode="none">
                              {fit(who, showActivityColumns ? 14 : 9)}
                            </text>
                          </box>
                          {/* paddingLeft must stay on both widths: without it a full-width
                        pair ("lead→nova") butts straight against the kind column
                        and reads as one word ("lead→novaresponse"). */}
                          <box width={showActivityColumns ? 16 : 11} paddingLeft={1} overflow="hidden">
                            <text fg={focused ? theme.text : eventTone(event, theme)} wrapMode="none">
                              {activityType}
                            </text>
                          </box>
                          <box flexGrow={1} minWidth={0} paddingLeft={1} overflow="hidden">
                            <text fg={focused ? theme.text : theme.muted} wrapMode="none">
                              {fit(activityDetail, Math.max(rightW - (showActivityColumns ? 41 : 27), 5))}
                            </text>
                          </box>
                        </box>
                      )
                    })
                  )}
                </box>
                <box
                  height={activityDetailH}
                  flexShrink={0}
                  border={['top']}
                  borderStyle="single"
                  borderColor={selectedEvent ? eventTone(selectedEvent, theme) : theme.border}
                  flexDirection="column"
                  overflow="hidden"
                >
                  {selectedEvent ? (
                    <>
                      {/* Both the header and every body row are padded to the same
                      width: a shorter line must overwrite the cells the previous
                      frame's longer line left behind, or leftovers show through. */}
                      <text fg={selectedEventMessage?.unanswered ? theme.amber : eventTone(selectedEvent, theme)} wrapMode="none">
                        {fit(
                          `DETAIL · ${eventClassLabel(eventClass(selectedEvent))} · ${selectedEvent.type}${selectedEventMessage?.replyRequired ? (selectedEventMessage.unanswered ? ' · REPLY REQUIRED · UNANSWERED' : ' · REPLY REQUIRED · ANSWERED') : ''}`,
                          detailWidth,
                        ).padEnd(detailWidth, ' ')}
                      </text>
                      <scrollbox
                        ref={eventDetailRef}
                        flexGrow={1}
                        minHeight={1}
                        scrollbarOptions={scrollbars}
                        onMouseScroll={(event) => event.stopPropagation()}
                      >
                        <text fg={theme.text} wrapMode="none">
                          {detailBodyLines.join('\n')}
                        </text>
                      </scrollbox>
                    </>
                  ) : (
                    <text fg={theme.dim} wrapMode="none">
                      Select an event to inspect its full detail
                    </text>
                  )}
                </box>
              </box>
            ) : null}
          </box>
        ) : null}
      </box>

      <box height={promptH} paddingX={1} backgroundColor={theme.surface2} alignItems="center" flexDirection="row">
        {messageTarget !== null ? (
          <>
            <text fg={theme.violet} wrapMode="none">{`> ${messageTarget}: `}</text>
            <box flexGrow={1} backgroundColor={theme.surface3}>
              <input focused value={messageDraft} maxLength={400} onInput={onMessageDraft} onSubmit={onSubmitMessage} />
            </box>
          </>
        ) : (
          <>
            <text fg={theme.cyan} wrapMode="none">
              {'› '}
            </text>
            {pendingLabel ? (
              <KeyHints hint={pendingLabel} theme={theme} width={innerW - 4} fg={theme.amber} />
            ) : (
              <KeyHints hint={promptHint} theme={theme} fg={theme.muted} width={innerW - 4} />
            )}
            <text fg={theme.cyan} wrapMode="none">
              {' ▌'}
            </text>
          </>
        )}
      </box>

      <box height={footerH} paddingX={1} alignItems="center" justifyContent="center" overflow="hidden">
        <box flexDirection="row" height={1}>
          <text fg={theme.dim} wrapMode="none">{`[${paneNumber(section)} ${section.toUpperCase()}]  `}</text>
          <KeyHints hint={footerText.replace('  │  ', ' · ')} theme={theme} width={Math.max(10, innerW - 2 - section.length - 6)} />
        </box>
      </box>
    </box>
  )
}
