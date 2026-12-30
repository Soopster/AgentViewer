// What both renderers' Projects views show, as rows and small text formats. No I/O.
import {
  THREAD_GROUP_LABELS,
  THREAD_GROUPS,
  type ProjectAgentChoice,
  type ProjectDetail,
  type ProjectEntry,
  type ProjectSetupItem,
  type ProjectThread,
  type ProjectTurn,
  type ProjectThreadDefaults,
  type ProjectView,
  type ThreadGroup,
} from '../../lib/projects/model'

export const TABS = ['overview', 'context', 'schedules', 'usage', 'settings'] as const
export type ProjectTab = (typeof TABS)[number]
export const TAB_LABELS: Record<ProjectTab, string> = { overview: 'Threads', context: 'Context', schedules: 'Schedules', usage: 'Usage', settings: 'Settings' }
export const GROUP_GLYPH: Record<ThreadGroup, string> = { waiting: '!', review: '◆', working: '●', landing: '▲', idle: '○', resolved: '✓' }
/** Claude's modes; another provider's threads follow its own configuration. */
export const PERMISSION_MODES = [
  ['auto', 'Auto: a classifier approves, and asks when unsure'],
  ['default', 'Ask first'],
  ['acceptEdits', 'Accept edits, ask for the rest'],
  ['plan', 'Plan only'],
] as const
export const permissionLabel = (mode: string | undefined) => PERMISSION_MODES.find(([id]) => id === (mode || 'default'))?.[1] ?? mode!
export const ALERTS = [
  ['attention', 'Failures and coordinator updates'],
  ['turns', 'Every finished turn'],
  ['off', 'Approvals and questions only'],
] as const
export const PROVIDERS = ['claude', 'codex', 'opencode', 'copilot', 'pi'] as const

export function age(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / 60_000))
  return minutes < 1 ? 'now' : minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.round(minutes / 60)}h` : `${Math.round(minutes / 1440)}d`
}

export const WELCOME_TITLE = 'What should we work on?'
export const WELCOME =
  'Give me one thing or a whole list. I answer quick questions here, start a thread for each piece of real work, and bring the results back.'

const clock = (at: Date) => at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
export function whenText(at: number, now: number): string {
  const then = new Date(at),
    days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000)
  return `${days === 0 ? 'Today' : days === -1 ? 'Tomorrow' : days === 1 ? 'Yesterday' : then.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} at ${clock(then)}`
}

export type TalkItem = { id: string } & (
  | { kind: 'time'; text: string }
  | { kind: 'user'; text: string; at?: number }
  | { kind: 'agent'; text: string; at?: number }
  | { kind: 'threads'; label: string; threads: { id?: string; title: string }[] }
  | { kind: 'note'; text: string; detail?: string }
)
/** A silence this long starts a new stretch of the conversation. */
const GAP_MS = 60 * 60_000
/** A conversation as it is drawn: times between its stretches, and threads started together as one line. */
export function talkItems(entries: readonly ProjectEntry[], now: number): TalkItem[] {
  const items: TalkItem[] = []
  let at = 0
  for (const entry of entries) {
    if (entry.at) {
      if (entry.at - at > GAP_MS) items.push({ id: `t:${entry.id}`, kind: 'time', text: whenText(entry.at, now) })
      at = entry.at
    }
    if (entry.who !== 'event') {
      items.push({ id: entry.id, kind: entry.who, text: entry.text, ...(entry.at ? { at: entry.at } : {}) } as TalkItem)
      continue
    }
    if (entry.event === 'started' || entry.event === 'messaged') {
      const [verb, one] = entry.event === 'started' ? ['Created', 'a thread'] : ['Messaged', 'a thread']
      const thread = { title: entry.text, ...(entry.thread ? { id: entry.thread } : {}) },
        previous = items.at(-1)
      if (previous?.kind === 'threads' && previous.label.startsWith(verb!)) {
        if (previous.threads.some((item) => item.id && item.id === entry.thread)) continue
        previous.threads.push(thread)
        previous.label = `${verb} ${previous.threads.length} threads`
      } else items.push({ id: entry.id, kind: 'threads', label: `${verb} ${one}`, threads: [thread] })
    } else
      items.push({
        id: entry.id,
        kind: 'note',
        text:
          entry.event === 'stopped'
            ? 'Stopped before it finished'
            : entry.event === 'delivered'
              ? `Delivered ${entry.text}`
              : entry.text.endsWith('.md')
                ? 'Updated project memory'
                : `Remembered: ${entry.text}`,
        ...(entry.detail ? { detail: entry.detail } : {}),
      })
  }
  return items
}

const matches = (thread: ProjectThread, search: string) =>
  `${thread.title} ${thread.task} ${thread.worktree?.branch ?? ''} ${thread.agent.provider}`.toLowerCase().includes(search)
export function groupedThreads(project: ProjectView, search = ''): { group: ThreadGroup; label: string; threads: ProjectThread[] }[] {
  return THREAD_GROUPS.map((group) => ({
    group,
    label: THREAD_GROUP_LABELS[group],
    threads: project.threads
      .filter((thread) => project.groups[thread.id] === group && matches(thread, search.trim().toLowerCase()))
      .sort((a, b) => b.activeAt - a.activeAt),
  })).filter((item) => item.threads.length)
}

export const askLine = (turn: ProjectTurn) =>
  turn.asks?.length
    ? `asks: ${turn.asks[0]!.questions?.[0]?.question ?? turn.asks[0]!.title}${turn.asks.length > 1 ? ` (and ${turn.asks.length - 1} more)` : ''}`
    : 'needs an approval or an answer; open it'
const runningCount = (project: ProjectView) =>
  project.threads.filter((thread) => thread.turn.state === 'running' && !project.interrupted.includes(thread.id)).length

/** The project a session belongs to, and which of its conversations it is. */
export function membershipOf(projects: readonly ProjectView[], sessionId: string): { project: string; thread: string | null } | null {
  for (const project of projects) {
    if (project.coordinator.session?.sessionId === sessionId) return { project: project.id, thread: null }
    const thread = project.threads.find((item) => item.session?.sessionId === sessionId)
    if (thread) return { project: project.id, thread: thread.id }
  }
  return null
}

export function setupText(item: ProjectSetupItem): { text: string; detail: string } {
  const why = item.why ? `${item.why} · ` : ''
  return item.kind === 'repository'
    ? { text: `Repository ${item.path}`, detail: item.why ?? '' }
    : item.kind === 'schedule'
      ? { text: `Schedule "${item.name}", ${item.when}`, detail: `${why}${item.prompt}` }
      : { text: 'Instructions for every session', detail: `${why}${item.text}` }
}

/** Why a thread sits where it does, in a few words. */
export function threadNote(project: ProjectView, thread: ProjectThread, doing?: string | null): string {
  if (project.interrupted.includes(thread.id)) return 'interrupted: the app running it closed. Send it a message to go on.'
  if (thread.turn.answerError && thread.turn.needsInput) return `your answer did not go through: ${thread.turn.answerError}`
  if (thread.turn.needsInput) return askLine(thread.turn)
  if (thread.turn.error) return thread.turn.error
  if (thread.worktree?.unprepared && thread.turn.state === 'running') return 'running the setup command'
  if (thread.turn.state === 'queued')
    return runningCount(project) >= project.maxRunning
      ? `waiting for a place: ${project.maxRunning} thread${project.maxRunning === 1 ? '' : 's'} may work at once`
      : project.status === 'active'
        ? 'starting'
        : `starts when the project resumes`
  if (thread.queue.length) return `${thread.queue.length} message${thread.queue.length === 1 ? '' : 's'} waiting for its turn to end`
  const last = thread.lastReply
    ?.split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (thread.turn.background) return `still running in the background${last?.[0] ? ` · ${last[0]}` : ''}`
  return thread.turn.state === 'running' ? doing || 'Working' : (last?.at(thread.turn.asked ? -1 : 0) ?? '')
}

export function coordinatorLine(project: ProjectView): string {
  const { coordinator } = project
  if (project.status !== 'active') return project.status
  if (coordinator.turn.state === 'running') return coordinator.turn.needsInput ? askLine(coordinator.turn) : 'working'
  if (coordinator.continueAt) return coordinator.turn.error ?? 'waiting for a usage limit to reset'
  if (coordinator.queue.length) return 'about to read your message'
  if (coordinator.turn.error) return `failed: ${coordinator.turn.error}`
  return coordinator.session ? 'ready' : 'write to it to begin'
}

/** `provider[:account] [model] [effort]`, as a person types it. */
export const agentText = (agent: ProjectAgentChoice) =>
  [`${agent.provider}${agent.providerInstanceId ? `:${agent.providerInstanceId}` : ''}`, agent.model, agent.effort].filter(Boolean).join(' ')
export function parseAgent(text: string): ProjectAgentChoice {
  const [who = '', model, effort, ...rest] = text.trim().split(/\s+/)
  const [provider, ...instance] = who.split(':')
  if (!(PROVIDERS as readonly string[]).includes(provider!) || rest.length)
    throw new Error(`Write it as provider[:account] [model] [effort], with one of ${PROVIDERS.join(', ')}`)
  return {
    provider: provider as ProjectAgentChoice['provider'],
    ...(instance.length ? { providerInstanceId: instance.join(':') } : {}),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
  }
}

export const tokensText = (tokens: number | null) =>
  tokens === null ? 'unknown' : tokens >= 1e6 ? `${(tokens / 1e6).toFixed(1)}M` : tokens >= 1e3 ? `${Math.round(tokens / 1e3)}k` : String(tokens)
export const costText = (cost: number | null) => (cost === null ? 'unknown' : `$${cost.toFixed(2)}`)
/** Adds what is known and says how much is not. */
export function usageTotal(rows: ProjectDetail['usage']): string {
  const known = rows.filter((row) => row.cost !== null),
    missing = rows.length - known.length
  if (rows.length && !known.length) return 'No usage read yet'
  return `${costText(known.reduce((sum, row) => sum + row.cost!, 0))} known${missing ? `; ${missing} of ${rows.length} sessions not read yet or without a listed price` : ''}`
}

export type RowAction =
  | { kind: 'thread'; thread: ProjectThread }
  | { kind: 'group'; group: ThreadGroup }
  | { kind: 'suggestion' | 'setup'; id: string }
  | {
      kind: 'field'
      field:
        | 'name'
        | 'goal'
        | 'instructions'
        | 'coordinator'
        | 'threads'
        | 'icon'
        | 'permission'
        | 'continue'
        | 'running'
        | 'alerts'
        | 'explore'
        | 'restart'
        | 'pulls'
        | 'setup'
    }
  | { kind: 'repository' | 'file'; path: string }
  | { kind: 'note'; name: string }
  | { kind: 'schedule'; id: string }
export type ProjectRow = {
  id: string
  text: string
  /** Drawn in a column beside the text. */ value?: string
  detail?: string
  age?: string
  tone: 'heading' | 'normal' | 'muted' | 'warn' | 'active' | 'good'
  action?: RowAction
}

const TONE: Record<ThreadGroup, ProjectRow['tone']> = { waiting: 'warn', review: 'active', working: 'good', landing: 'good', idle: 'normal', resolved: 'muted' }
/** When a thread opens one. */
export const PULL_REQUESTS = [
  ['asked', 'when I ask'],
  ['ready', 'by itself, when its change is ready'],
] as const
/** The repository itself, when what is open is one of its task worktrees. */
export const mainCheckout = (path: string) => path.replace(/\/\.brumby-worktrees\/.*$/, '')
/** A path as a person writes it. */
export const shortPath = (path: string) => path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~')
const one = (text: string) => text.replace(/\s+/g, ' ').trim()

export function projectRows(
  project: ProjectView,
  detail: ProjectDetail | null,
  tab: ProjectTab,
  now: number,
  {
    skipped = [],
    folded = [],
    search = '',
    doing = {},
  }: { skipped?: readonly string[]; folded?: readonly ThreadGroup[]; search?: string; doing?: Record<string, string> } = {},
): ProjectRow[] {
  const heading = (text: string): ProjectRow => ({ id: `h:${text}`, text, tone: 'heading' })
  if (tab === 'overview') {
    const rows: ProjectRow[] = []
    if (project.setup.length)
      rows.push(
        heading('Recommended setup'),
        ...project.setup.map((item): ProjectRow => ({
          id: item.id,
          tone: 'normal',
          text: `${skipped.includes(item.id) ? '[ ]' : '[x]'} ${setupText(item).text}`,
          detail: one(setupText(item).detail),
          action: { kind: 'setup', id: item.id },
        })),
      )
    for (const { group, label, threads } of groupedThreads(project, search)) {
      // A search shows what it found wherever that is.
      const closed = folded.includes(group) && !search
      rows.push({ ...heading(`${label} · ${threads.length} ${closed ? '▸' : '▾'}`), id: `g:${group}`, action: { kind: 'group', group } })
      if (!closed)
        for (const thread of threads)
          rows.push({
            id: thread.id,
            tone: TONE[group],
            text: `${GROUP_GLYPH[group]} ${thread.title}`,
            age: age(thread.activeAt, now),
            detail: [thread.pr ? `PR #${thread.pr.number}` : '', one(threadNote(project, thread, doing[thread.id]))].filter(Boolean).join(' · '),
            action: { kind: 'thread', thread },
          })
    }
    if (project.suggestions.length)
      rows.push(
        heading('Suggested'),
        ...project.suggestions.map((item): ProjectRow => ({
          id: item.id,
          tone: 'normal',
          text: `+ ${item.title}`,
          detail: one(item.task),
          action: { kind: 'suggestion', id: item.id },
        })),
      )
    if (!rows.length)
      rows.push({
        id: 'empty',
        tone: 'muted',
        text: search ? `No thread matches "${search}".` : 'No threads yet. Each piece of work the coordinator hands out appears here.',
      })
    return rows
  }
  if (tab === 'settings') {
    const field = (name: Extract<RowAction, { kind: 'field' }>['field'], text: string, value?: string, note?: string): ProjectRow => ({
      id: name,
      text,
      tone: 'normal',
      ...(value === undefined ? {} : { value }),
      ...(note ? { detail: note } : {}),
      action: { kind: 'field', field: name },
    })
    return [
      heading('Project'),
      field('name', 'Name', project.name),
      field('icon', 'Icon', project.icon ?? '▦'),
      field(
        'alerts',
        'Notify me about',
        ALERTS.find(([id]) => id === project.alerts)?.[1] ?? project.alerts,
        'Approvals and questions always notify. Session alerts chooses how.',
      ),
      heading('Coordinator'),
      field(
        'coordinator',
        'Runs on',
        agentText(project.coordinator),
        project.coordinator.session ? 'Its provider is fixed now that it has started.' : 'provider[:account] [model] [effort]',
      ),
      field('explore', 'Look the project over and propose a setup'),
      ...(project.coordinator.session ? [field('restart', 'Restart it', undefined, 'A new conversation; threads, memory and schedules carry over.')] : []),
      heading('Threads'),
      field('threads', 'Run on', agentText(project.threadDefaults), 'The coordinator can choose another for a thread.'),
      field('permission', 'Permissions', permissionLabel(project.threadDefaults.permissionMode), 'Claude threads only.'),
      field('setup', 'Setup command', project.setupCommand ? one(project.setupCommand) : 'none', 'Runs in each new worktree before its thread starts.'),
      field('running', 'At once', String(project.maxRunning), 'The rest wait their turn.'),
      field('pulls', 'Pull requests', PULL_REQUESTS.find(([id]) => id === project.pullRequests)?.[1], 'They never merge one.'),
      field('continue', 'After a usage limit', project.continueOnLimitReset ? 'continue by themselves' : 'wait for me', 'Claude only.'),
    ]
  }
  if (!detail) return [{ id: 'loading', text: 'Loading…', tone: 'muted' }]
  if (tab === 'context')
    return [
      heading('Goal'),
      { id: 'goal', text: project.goal || 'None yet', tone: project.goal ? 'normal' : 'muted', action: { kind: 'field', field: 'goal' } },
      heading('Instructions for every session'),
      {
        id: 'instructions',
        text: one(project.instructions) || 'None yet',
        tone: project.instructions ? 'normal' : 'muted',
        action: { kind: 'field', field: 'instructions' },
      },
      heading('Repositories'),
      ...project.repositories.map((path): ProjectRow => ({ id: `r:${path}`, text: shortPath(path), tone: 'normal', action: { kind: 'repository', path } })),
      ...(project.repositories.length ? [] : [{ id: 'r', text: 'None: threads work in the project folder', tone: 'muted' as const }]),
      heading('Files'),
      ...detail.files.map((file): ProjectRow => ({
        id: `f:${file.name}`,
        text: file.name,
        detail: `${Math.max(1, Math.round(file.bytes / 1024))} KB${file.from ? ` · from ${file.from}` : ' copy'}`,
        tone: 'normal',
        action: { kind: 'file', path: file.name },
      })),
      ...project.folders.map((path): ProjectRow => ({
        id: `d:${path}`,
        text: path,
        detail: 'folder, read in place',
        tone: 'normal',
        action: { kind: 'file', path },
      })),
      ...(detail.files.length + project.folders.length ? [] : [{ id: 'f', text: 'None attached', tone: 'muted' as const }]),
      heading('Memory'),
      ...detail.notes.map((note): ProjectRow => ({
        id: `n:${note.name}`,
        text: note.name === 'MEMORY.md' ? 'MEMORY.md (index)' : note.title,
        tone: 'normal',
        action: { kind: 'note', name: note.name },
      })),
      ...(detail.notes.length ? [] : [{ id: 'n', text: 'Nothing remembered yet', tone: 'muted' as const }]),
    ]
  if (tab === 'schedules')
    return detail.schedules.length
      ? detail.schedules.map((item) => ({
          id: item.id,
          text: `${item.enabled ? '●' : '○'} ${item.name}: ${item.when}`,
          detail: item.lastError ? `last run failed: ${item.lastError}` : one(item.prompt),
          tone: item.lastError ? 'warn' : item.enabled ? 'good' : 'normal',
          action: { kind: 'schedule', id: item.id },
        }))
      : [{ id: 'empty', text: 'No schedules. Add one, or ask the coordinator to propose one; proposals stay off until you turn them on.', tone: 'muted' }]
  return [
    { id: 'total', text: usageTotal(detail.usage), tone: 'heading' },
    ...detail.usage.map((row, at): ProjectRow => ({
      id: `u${at}`,
      text: row.label,
      value: row.cost === null && row.tokens === null ? 'not read yet' : `${costText(row.cost)} · ${tokensText(row.tokens)} tokens`,
      detail: row.provider,
      tone: row.cost === null ? 'muted' : 'normal',
    })),
    { id: 'scan', text: 'Read from Analytics, which must have scanned a session since its last turn.', tone: 'muted' },
  ]
}
