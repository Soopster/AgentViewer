// Projects: one coordinator chat and the threads (full sessions) it hands work to. No Node imports:
// both renderers read this. What a thread needs from the person is derived here, never stored.
import type { AgentProvider } from '../types'
import type { PendingQuestion, PendingQuestionAnswers, PermissionResponse } from '../permissions'

export const INSTRUCTIONS_MAX_CHARS = 16_000
export const REPORT_MAX_CHARS = 2_000
export const AUTO_RESOLVE_MS = 7 * 86_400_000
export const RUNNING_MAX = 20
export const RUNNING_DEFAULT = 5

export type ProjectSessionRef = { provider: AgentProvider; providerInstanceId?: string; sessionId: string }
export type ProjectAgentChoice = { provider: AgentProvider; providerInstanceId?: string; model?: string; effort?: string }
export type ProjectThreadDefaults = ProjectAgentChoice & { permissionMode?: string }

export type ProjectPullRequest = {
  url: string
  number: number
  repo: string
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  approved: boolean
  autoMerge: boolean
  /** In the repository's merge queue. */ queued?: boolean
}
export type ProjectWorktree = { path: string; branch: string; repoRoot: string }

/** What a stopped turn is asking, as any client can show it. `token` binds an answer to exactly this ask. */
export type ProjectAsk = {
  id: string
  token: string
  title: string
  detail?: string
  command?: string
  diff?: string
  plan?: string
  questions?: PendingQuestion[]
  /** The provider allows a standing grant. */
  always?: boolean
  /** The provider says approving must not be one stray key away. */
  careful?: boolean
  /** It has to be answered in the session itself: a secret, or a page to open. */
  inChat?: boolean
}
export type ProjectAnswer = { ask: string; token: string; response?: PermissionResponse; answers?: PendingQuestionAnswers }

/** Written by the process running the turn; other processes cannot see its registry. */
export type ProjectTurn = {
  /** `queued` has work waiting for a process to claim it; `running` belongs to `hostPid`. */
  state: 'queued' | 'running' | 'done' | 'failed'
  hostPid: number
  at: number
  /** The turn is stopped on an approval or a question. */
  needsInput?: boolean
  asks?: ProjectAsk[]
  /** Why the last answer did not reach the provider. */
  answerError?: string
  /** The reply ended by asking the person something. */
  asked?: boolean
  error?: string
  /** Interrupted because someone asked, so however it ends is not a failure. */
  stopped?: boolean
  /** The turn ended with commands or subagents still at work, which may start more by themselves. When that was last seen. */
  background?: number
}

/** Messages wait here until the process that owns the session is free to send them. */
export type ProjectMailbox = {
  queue: string[]
  stopRequested?: boolean
  answers?: ProjectAnswer[]
  /** A usage limit cut it off; it goes on by itself at this time. */
  continueAt?: number
  /** Start a new conversation once the turn in hand has stopped. */
  restart?: boolean
  /** The conversation before a restart, for the new one to read once. */
  previous?: ProjectSessionRef
  /** Every conversation a restart left behind; what they used still counts. */
  replaced?: ProjectSessionRef[]
}

export type ProjectThread = ProjectMailbox & {
  id: string
  title: string
  task: string
  session: ProjectSessionRef | null
  cwd: string
  /** `base` is what the branch starts from: the repository's default branch unless named. */
  worktree?: ProjectWorktree & { base?: string; /** The setup command has not succeeded in it yet. */ unprepared?: boolean }
  /** Worktrees of other repositories, added by the thread for itself. */
  added?: ProjectWorktree[]
  /** It went on in a new session because the last one was full, and has not finished a turn since. */
  renewed?: boolean
  turn: ProjectTurn
  pr?: ProjectPullRequest
  /** Nobody follows its pull request's checks and reviews. */
  unwatched?: boolean
  lastReply?: string
  agent: ProjectAgentChoice & { permissionMode?: string }
  /** The session's title was set to the thread's. */
  titled?: boolean
  createdAt: number
  activeAt: number
  resolvedAt?: number
  /** Reopening outranks a merged pull request and the week of silence that resolved it. */
  reopenedAt?: number
}

/** One thread's newest reply, on its way to the coordinator. */
export type ProjectReport = {
  threadId: string
  at: number
  text: string
  failed?: boolean
  /** The coordinator was started for it once. */ woke?: boolean
  /** Its turn left work running that may still change the answer, so it wakes nobody before this. */ holdUntil?: number
}
export type ProjectSuggestion = { id: string; title: string; task: string }
/** Something the coordinator proposes adding to the project itself. Nothing happens until a person applies it. */
export type ProjectSetupItem = { id: string; why?: string } & (
  { kind: 'repository'; path: string } | { kind: 'schedule'; name: string; when: string; prompt: string } | { kind: 'instructions'; text: string }
)
/** A file a thread handed over. It sits among the project's files; this says whose it is. */
export type ProjectOutput = { name: string; from: string | null; at: number }
export type ProjectPullRequests = 'asked' | 'ready'
export type ProjectAlerts = 'attention' | 'turns' | 'off'

export type Project = {
  id: string
  name: string
  icon?: string
  goal: string
  instructions: string
  repositories: string[]
  coordinator: ProjectAgentChoice & ProjectMailbox & { session: ProjectSessionRef | null; cwd: string; turn: ProjectTurn; lastReply?: string; titled?: boolean }
  threadDefaults: ProjectThreadDefaults
  /** Run in each new worktree before its thread starts. Only a person sets it. */
  setupCommand?: string
  continueOnLimitReset: boolean
  /** Threads that may work at once; the rest wait their turn. */
  maxRunning: number
  /** What is worth interrupting the person for, beside approvals and questions. */
  alerts: ProjectAlerts
  /** `ready`: a thread opens a pull request by itself once its change is done. */
  pullRequests: ProjectPullRequests
  status: 'active' | 'paused' | 'archived'
  threads: ProjectThread[]
  reports: ProjectReport[]
  /** Coordinator turns started by reports since a person last wrote. */
  autoWakes: number
  suggestions: ProjectSuggestion[]
  setup: ProjectSetupItem[]
  outputs: ProjectOutput[]
  scheduleIds: string[]
  /** Turned off by pause, and turned back on by resume. */
  pausedScheduleIds: string[]
  /** Folders the threads may read, by reference. */
  folders: string[]
  prCheckedAt?: number
  createdAt: number
  updatedAt: number
}

export const THREAD_GROUPS = ['waiting', 'review', 'working', 'landing', 'idle', 'resolved'] as const
export type ThreadGroup = (typeof THREAD_GROUPS)[number]
export const THREAD_GROUP_LABELS: Record<ThreadGroup, string> = {
  waiting: 'Waiting on you',
  review: 'Ready for review',
  working: 'Working',
  landing: 'Landing',
  idle: 'Idle',
  resolved: 'Resolved',
}

/** A live turn whose host process is gone was cut off: it is reported, never replayed. */
export function threadInterrupted(thread: ProjectThread, hostAlive: (pid: number) => boolean): boolean {
  return thread.turn.state === 'running' && !hostAlive(thread.turn.hostPid)
}

export function threadGroup(thread: ProjectThread, now: number, hostAlive: (pid: number) => boolean): ThreadGroup {
  if (thread.resolvedAt) return 'resolved'
  const { turn, pr } = thread
  const interrupted = threadInterrupted(thread, hostAlive)
  // Queued work, or a message waiting for the turn in hand, counts as work under way.
  const live = !interrupted && (turn.state === 'running' || turn.state === 'queued' || thread.queue.length > 0)
  if (!live) {
    if (pr?.state === 'MERGED' && !thread.reopenedAt) return 'resolved'
    if (!thread.continueAt && now - Math.max(thread.activeAt, thread.reopenedAt ?? 0) >= AUTO_RESOLVE_MS) return 'resolved'
  }
  if (turn.needsInput || interrupted) return 'waiting'
  if (live) return 'working'
  if (turn.asked || turn.state === 'failed') return 'waiting'
  if (pr?.state === 'OPEN') return pr.queued || (pr.approved && pr.autoMerge) ? 'landing' : 'review'
  if (turn.background && hostAlive(turn.hostPid)) return 'working'
  return 'idle'
}

export function describeThread(thread: ProjectThread, group: ThreadGroup): string {
  const parts = [`[${thread.id}] ${thread.title}`, THREAD_GROUP_LABELS[group].toLowerCase(), thread.agent.provider]
  if (thread.worktree?.branch) parts.push(thread.worktree.branch)
  if (thread.pr) parts.push(`PR ${thread.pr.url} (${thread.pr.state.toLowerCase()})`)
  if (thread.turn.error) parts.push(`error: ${thread.turn.error}`)
  return parts.join(' · ')
}

// The operations every surface speaks: the views, `brumby project` and the agents' tools.
export type ProjectOperation =
  | {
      type: 'create'
      name: string
      goal?: string
      instructions?: string
      repositories?: string[]
      coordinator?: ProjectAgentChoice
      threadDefaults?: ProjectThreadDefaults
      /** Its first thread is this session. */ fromSession?: ProjectSourceSession
      /** The coordinator reads this session, proposes a setup and goes on from it. */ pickUp?: ProjectSourceSession
      /** The coordinator looks the project over and proposes a setup before any work. */ explore?: boolean
      /** Files to copy in and folders to read. */ attach?: string[]
    }
  | {
      type: 'update'
      project: string
      patch: Partial<
        Pick<
          Project,
          | 'name'
          | 'icon'
          | 'goal'
          | 'instructions'
          | 'repositories'
          | 'threadDefaults'
          | 'setupCommand'
          | 'continueOnLimitReset'
          | 'maxRunning'
          | 'alerts'
          | 'pullRequests'
        >
      > & { coordinator?: ProjectAgentChoice }
    }
  | { type: 'pause' | 'resume' | 'archive' | 'delete'; project: string }
  | { type: 'message'; project: string; text: string }
  | { type: 'explore' | 'stop-coordinator' | 'restart-coordinator'; project: string }
  | { type: 'add-session' | 'pick-up'; project: string; session: ProjectSourceSession }
  | { type: 'answer'; project: string; thread?: string; answer: ProjectAnswer }
  | {
      type: 'start-thread'
      project: string
      title: string
      task: string
      repository?: string
      worktree?: boolean
      base?: string
      agent?: Partial<ProjectAgentChoice>
    }
  | { type: 'message-thread'; project: string; thread: string; text: string }
  | { type: 'stop-thread' | 'restart-thread' | 'resolve-thread' | 'reopen-thread' | 'delete-thread'; project: string; thread: string }
  | {
      type: 'update-thread'
      project: string
      thread: string
      patch: { title?: string; model?: string; effort?: string; permissionMode?: string; watch?: boolean }
    }
  | { type: 'add-repository'; project: string; thread: string; repository: string }
  | { type: 'suggest'; project: string; title: string; task: string }
  | { type: 'start-all-suggestions'; project: string }
  | {
      type: 'recommend'
      project: string
      item:
        | Omit<Extract<ProjectSetupItem, { kind: 'repository' }>, 'id'>
        | Omit<Extract<ProjectSetupItem, { kind: 'schedule' }>, 'id'>
        | Omit<Extract<ProjectSetupItem, { kind: 'instructions' }>, 'id'>
    }
  /** Applies the named recommendations and drops the others. */
  | { type: 'apply-setup'; project: string; items: string[] }
  | { type: 'start-suggestion' | 'dismiss-suggestion'; project: string; suggestion: string }
  | { type: 'remember'; project: string; title: string; text: string }
  | { type: 'save-note'; project: string; name: string; content: string; sha256: string | null }
  | { type: 'forget'; project: string; name: string }
  | { type: 'attach' | 'detach'; project: string; path: string; replace?: boolean }
  | { type: 'deliver'; project: string; path: string; session: string }
  | { type: 'schedule'; project: string; name: string; when: string; prompt: string; enabled?: boolean }
  | { type: 'toggle-schedule' | 'delete-schedule'; project: string; schedule: string }

export type ProjectSourceSession = ProjectSessionRef & { title?: string; cwd: string }
export type ProjectResult = { message: string; /** Part of it was not done; the message says what. */ incomplete?: boolean; project?: string; thread?: string }
export type ProjectNote = { name: string; title: string; content: string; sha256: string }
export type ProjectUsageRow = { label: string; provider: string; tokens: number | null; cost: number | null }
export type ProjectSchedule = { id: string; name: string; when: string; prompt: string; enabled: boolean; nextRunAt?: number; lastError?: string }
export type ProjectView = Project & {
  groups: Record<string, ThreadGroup>
  interrupted: string[]
  /** Threads waiting on the person. */
  waiting: number
}
export type ProjectDetail = {
  notes: ProjectNote[]
  filesPath: string
  files: { name: string; bytes: number; from?: string }[]
  schedules: ProjectSchedule[]
  usage: ProjectUsageRow[]
}
export type ProjectsSnapshot = { projects: ProjectView[]; problems: string[] }

/** One line of a project conversation, with briefings and tool detail left out. */
export type ProjectEntry = {
  id: string
  who: 'user' | 'agent' | 'event'
  text: string
  at?: number
  event?: 'started' | 'messaged' | 'remembered' | 'delivered' | 'stopped'
  /** The thread an event is about. */ thread?: string
  detail?: string
}
export type ProjectTask = { text: string; state: 'open' | 'doing' | 'done' }
/** A session outside every project, which one of them could pick up. */
export type RecentSession = ProjectSourceSession & { title: string; at: number }
export type ProjectConversation = {
  entries: ProjectEntry[]
  /** There is more before the first entry; the chat itself has it all. */
  cut: boolean
  /** The agent's own checklist. */
  tasks: ProjectTask[]
  /** The newest thing a running turn did. */
  doing: string | null
}
