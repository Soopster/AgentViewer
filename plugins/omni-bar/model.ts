import {
  DEFAULT_OMNI_LAYOUT,
  isContributedId,
  isPinnedId,
  omniGlyph,
  pinnedCommandId,
  withBarItems,
  type OmniItemId,
  type OmniLayout,
  type OmniLayoutId,
} from './layout'
import type { BarItemReading, ShellOverviewBarItem } from '../../lib/plugins/barItems'
import { stepSessionTrail } from './navigation'
import type { GitSummary } from '../../lib/gitProvider'
import { PR_ACTION_LABELS, resolvePrNextAction } from '../../lib/github/prWork'
import { stripPrEntry, type StripTone } from '../../lib/sessionStripStats'
import type {
  PluginShellOverview,
  ShellOverviewAction,
  ShellOverviewLimit,
  ShellOverviewPr,
  ShellOverviewSnapshot,
  ShellOverviewWaiting,
} from '../../lib/plugins/shellOverview'

/** Plugin commands the bar can offer: command id, bar label, menu label. Each shows only while its plugin is enabled. */
export const OMNI_COMMAND_SHORTCUTS = [
  { id: 'files', text: 'Files', label: 'Browse project files' },
  { id: 'processes', text: 'Terminal', label: 'Open terminal and processes' },
  { id: 'index-search', text: 'Search', label: 'Search session history' },
  { id: 'editor', text: 'Editor', label: 'Open project editor' },
  { id: 'pull-requests', text: 'PRs', label: 'Review pull requests' },
  { id: 'github', text: 'GitHub', label: 'Open GitHub inbox, issues and actions' },
  { id: 'checkpoints', text: 'Checkpoints', label: 'Review turn checkpoints' },
  { id: 'analytics', text: 'Analytics', label: 'Open analytics' },
  { id: 'schedules-open', text: 'Schedules', label: 'Open schedules' },
  { id: 'second-opinion', text: '2nd opinion', label: 'Get a second opinion on a turn' },
  { id: 'daily-summary', text: 'Summary', label: 'Open the daily summary' },
  { id: 'chief-of-staff-open', text: 'Chief', label: 'Open Chief of Staff' },
  { id: 'coord-teammates', text: 'Teammates', label: 'Open teammates for this conversation' },
  { id: 'skill-picker', text: 'Skills', label: 'Pick a skill for this prompt' },
  { id: 'focus-mode', text: 'Focus', label: 'Open Focus Mode' },
] as const
export type OmniCommandId = (typeof OMNI_COMMAND_SHORTCUTS)[number]['id']
/** The bar's own surfaces, opened by commands of the same name. */
type OmniOwnCommand = 'omni-bar-git' | 'omni-bar-pin' | 'omni-bar-settings'
const COMMAND_IDS: readonly string[] = [...OMNI_COMMAND_SHORTCUTS.map((shortcut) => shortcut.id), 'omni-bar-git', 'omni-bar-pin', 'omni-bar-settings']
const isCommandAction = (action: OmniAction): action is OmniCommandId | OmniOwnCommand => COMMAND_IDS.includes(action)

type OmniNavAction = 'back' | 'forward' | 'search'
export type OmniAction =
  ShellOverviewAction | OmniCommandId | OmniNavAction | OmniOwnCommand | 'waiting' | 'linked-pr' | 'usage' | 'stop' | `bar:${string}` | `command:${string}`
export const OMNI_ACTIONS: readonly { id: OmniAction; label: string }[] = [
  { id: 'back', label: 'Back to the previous session' },
  { id: 'forward', label: 'Forward to the next session' },
  { id: 'search', label: 'Search sessions' },
  { id: 'repository', label: 'Open Git status' },
  { id: 'session', label: 'Focus selected transcript' },
  { id: 'spaces', label: 'Switch Space' },
  { id: 'attention', label: 'Jump to the session that has waited longest' },
  { id: 'waiting', label: 'List sessions that need you' },
  { id: 'linked-pr', label: 'Pull request: next step' },
  { id: 'stop', label: 'Stop the running turn' },
  { id: 'omni-bar-git', label: 'Git actions' },
  { id: 'commands', label: 'Open command palette' },
  { id: 'new-session', label: 'New session' },
  ...OMNI_COMMAND_SHORTCUTS.map(({ id, label }) => ({ id, label })),
  { id: 'omni-bar-pin', label: 'Pin a command to the omni bar' },
  { id: 'omni-bar-settings', label: 'Customize omni bar' },
]

export function availableActions(overview: PluginShellOverview): { id: OmniAction; label: string }[] {
  // Another plugin's item is listed here whether or not the bar shows it, so it has a keyboard way in.
  const contributed = (overview.barItems ?? []).filter((item) => item.run).map((item) => ({ id: `bar:${item.key}` as const, label: item.label }))
  const host = OMNI_ACTIONS.filter((action) => {
    if (action.id === 'back' || action.id === 'forward') return Boolean(overview.openSession)
    if (action.id === 'search') return Boolean(overview.openSession) && Boolean(overview.commands?.ids.includes('omni-bar-search'))
    if (action.id === 'waiting') return Boolean(overview.snapshot.waiting?.length && overview.commands?.ids.includes('omni-bar-waiting'))
    if (action.id === 'linked-pr') return Boolean(overview.pullRequest)
    if (action.id === 'stop') return Boolean(overview.snapshot.running && overview.stop)
    if (action.id === 'session') return Boolean(overview.snapshot.sessionKey)
    if (action.id === 'spaces') return Boolean(overview.snapshot.spaces)
    return !isCommandAction(action.id) || overview.commands?.ids.includes(action.id)
  })
  // Settings stays last.
  const settingsAt = host.findIndex((action) => action.id === 'omni-bar-settings')
  return settingsAt < 0 ? [...host, ...contributed] : [...host.slice(0, settingsAt), ...contributed, ...host.slice(settingsAt)]
}

/**
 * Longest-waiting first. Hosts do not all know when an ask arrived, so a
 * session's place is set the first time it is listed; one that stops waiting
 * and asks again goes to the back.
 */
export function createWaitingOrder() {
  let seen = new Map<string, number>()
  let next = 0
  return (waiting: readonly ShellOverviewWaiting[]): ShellOverviewWaiting[] => {
    seen = new Map(waiting.map((entry) => [entry.key, seen.get(entry.key) ?? next++]))
    return [...waiting].sort((a, b) => seen.get(a.key)! - seen.get(b.key)!)
  }
}
export const orderWaiting = createWaitingOrder()

/** The longest-waiting session that is not already on screen, else the one that is. */
export function nextWaiting(waiting: readonly ShellOverviewWaiting[], currentKey: string | null): ShellOverviewWaiting | undefined {
  return waiting.find((entry) => entry.key !== currentKey) ?? waiting[0]
}

export function runOmniAction(overview: PluginShellOverview, action: OmniAction) {
  const jump =
    action === 'attention' && overview.openWaiting ? nextWaiting(orderWaiting(overview.snapshot.waiting ?? []), overview.snapshot.sessionKey) : undefined
  if (jump) overview.openWaiting!(jump.key)
  else if (action === 'stop') {
    if (overview.snapshot.running) overview.stop?.()
  } else if (action.startsWith('command:')) {
    const id = pinnedCommandId(action)
    if (overview.commands?.ids.includes(id)) overview.commands.run(id)
  } else if (action.startsWith('bar:')) overview.barItems?.find((item) => `bar:${item.key}` === action)?.run?.()
  else if (action === 'waiting') {
    if (overview.commands?.ids.includes('omni-bar-waiting')) overview.commands.run('omni-bar-waiting')
  } else if (action === 'linked-pr') overview.pullRequest?.act()
  else if (action === 'usage') {
    if (overview.commands?.ids.includes('analytics')) overview.commands.run('analytics')
    else overview.run('session')
  } else if (action === 'back' || action === 'forward') stepSessionTrail(overview, action === 'back' ? -1 : 1)
  else if (action === 'search') {
    if (overview.commands?.ids.includes('omni-bar-search')) overview.commands.run('omni-bar-search')
  } else if (isCommandAction(action)) {
    if (overview.commands?.ids.includes(action)) overview.commands.run(action)
  } else overview.run(action as ShellOverviewAction)
}

export function elapsedLabel(startedAt: number | null, now: number): string {
  if (startedAt === null) return ''
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000))
  const minutes = Math.floor(seconds / 60)
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`
}

export type OmniSegment = { action: OmniAction; text: string; disabled?: boolean; tone?: StripTone; title?: string }
/** Below this the bar has no room for readings. A Web header beside the sidebar is about this wide. */
export const READING_MIN_COLUMNS = 70
/** Readings the bar watches for itself rather than taking from the snapshot. */
export type OmniLive = {
  readonly pr?: ShellOverviewPr | null
  readonly limit?: ShellOverviewLimit | null
  /** Set while the selected turn can be stopped; `armed` after one click, waiting for the second. */
  readonly stop?: 'ready' | 'armed'
  /** Names of the pinned commands, by command id. */
  readonly pinned?: ReadonlyMap<string, string>
  /** Other plugins' items that have something to show, by key. */
  readonly items?: ReadonlyMap<string, { readonly item: ShellOverviewBarItem; readonly reading: BarItemReading }>
}

function pullRequestSegment(pr: ShellOverviewPr, width: number, glyph: string): OmniSegment {
  const entry = stripPrEntry(pr)
  const next = resolvePrNextAction(pr)
  return { action: 'linked-pr', tone: entry.tone, text: `${glyph} ${entry.text}${next && width >= 140 ? ` ▸ ${PR_ACTION_LABELS[next]}` : ''}` }
}

/** Context first. Cost needs a wide bar unless there is no context to show; a limit is shown there too, and from 75% at any width. */
function usageSegment(snapshot: ShellOverviewSnapshot, live: OmniLive, width: number, glyph: string): OmniSegment | null {
  const { contextPercent, costUsd, limit: held } = snapshot.usage ?? {}
  const limit = held ?? live.limit ?? undefined
  const wide = width >= 140
  const parts = [
    contextPercent === undefined ? '' : `ctx ${Math.round(contextPercent)}%`,
    (wide || contextPercent === undefined) && costUsd !== undefined && costUsd >= 0.005 ? `~$${costUsd.toFixed(2)}` : '',
    limit && (wide || limit.percent >= 75) ? `${limit.label} ${Math.round(limit.percent)}%` : '',
  ].filter(Boolean)
  if (!parts.length) return null
  const tone: StripTone =
    (limit?.percent ?? 0) >= 90 || (contextPercent ?? 0) >= 80 ? 'bad' : (limit?.percent ?? 0) >= 75 || (contextPercent ?? 0) >= 60 ? 'warn' : 'dim'
  return { action: 'usage', tone, text: `${glyph} ${parts.join(' · ')}` }
}
export type OmniNavState = { readonly back: boolean; readonly forward: boolean }
export function overviewSegments(
  snapshot: ShellOverviewSnapshot,
  git: GitSummary | null,
  width: number,
  now: number,
  commands: readonly string[] = [],
  layout: OmniLayout = DEFAULT_OMNI_LAYOUT,
  glyph: (id: OmniItemId | 'commands') => string = omniGlyph,
  nav: OmniNavState = { back: false, forward: false },
  live: OmniLive = {},
): OmniSegment[] {
  const project = snapshot.cwd.replace(/\\/g, '/').split('/').filter(Boolean).at(-1) || snapshot.cwd || 'Workspace'
  const offered = [...(live.items?.values() ?? [])].map((entry) => entry.item)
  const enabled = withBarItems(layout, offered)
    .filter((item) => item.enabled)
    .map((item) => item.id)
  // "0 running · 0 needs input" under a warning icon asks for attention nothing needs.
  const quiet = snapshot.runningCount === 0 && snapshot.attentionCount === 0
  const attention: OmniSegment = {
    action: 'attention',
    text: `${glyph('attention')}${width < 60 ? snapshot.attentionCount : ' ' + `${snapshot.runningCount} running · ${snapshot.attentionCount} needs input`}`,
  }
  // With more than one waiting, the rest are a list beside the count.
  const waitingMenu: OmniSegment[] =
    (snapshot.waiting?.length ?? 0) > 1 && commands.includes('omni-bar-waiting') ? [{ action: 'waiting', text: glyph('waiting' as OmniItemId) }] : []
  const attentionSegments = [attention, ...waitingMenu]
  const stop: OmniSegment | null =
    live.stop && snapshot.running && enabled.includes('stop')
      ? {
          action: 'stop',
          tone: live.stop === 'armed' ? 'bad' : undefined,
          text: `${glyph('stop')} Stop${live.stop === 'armed' ? '?' : ' '}`,
          title: live.stop === 'armed' ? 'Click again to stop' : 'Stop the running turn (two clicks)',
        }
      : null
  const stopCells = stop ? stop.text.length + 2 : 0
  // Command access is the way back to everything else: always present, always last.
  const commandsSegment: OmniSegment = { action: 'commands', text: `${glyph('commands')} ${width < 40 ? 'Cmds' : 'Commands…'}` }
  const history: OmniSegment[] = [
    { action: 'back', text: omniGlyph('back'), disabled: !nav.back },
    { action: 'forward', text: omniGlyph('forward'), disabled: !nav.forward },
  ]
  const spaceName = [snapshot.spaces?.name, snapshot.spaces?.workspace].filter(Boolean).join(' / ')
  const spaceLabel = width < 100 || !spaceName ? 'Spaces' : spaceName.length > 36 ? `${spaceName.slice(0, 35)}…` : spaceName
  const spaces: OmniSegment | null = snapshot.spaces && enabled.includes('spaces') ? { action: 'spaces', text: `${glyph('spaces')} ${spaceLabel}` } : null
  if (width < 60)
    return [
      ...(width >= 30 && enabled.includes('history') ? history : []),
      ...(width >= 40 && spaces ? [spaces] : []),
      ...(width >= 30 && stop ? [stop] : []),
      ...(!quiet && enabled.includes('attention') ? attentionSegments : []),
      commandsSegment,
    ]
  const changes = git ? git.modified + git.untracked : 0
  const repository =
    width >= 100 && git
      ? `${project} / ${git.branch} · ${changes ? `${changes} changed` : 'clean'}${git.stashes ? ` · ${git.stashes} stashed` : ''}`
      : `${project}${git ? ` / ${git.branch}` : ''}`
  const elapsed = snapshot.running ? elapsedLabel(snapshot.startedAt, now) : ''
  const label = (id: OmniCommandId) => OMNI_COMMAND_SHORTCUTS.find((shortcut) => shortcut.id === id)!.text
  // Readings, not shortcuts: they take their room before any shortcut does.
  const readings = new Map<OmniLayoutId, OmniSegment>()
  if (width >= READING_MIN_COLUMNS) {
    const pr = enabled.includes('linked-pr') && live.pr ? pullRequestSegment(live.pr, width, glyph('linked-pr')) : null
    const usage = enabled.includes('usage') ? usageSegment(snapshot, live, width, glyph('usage')) : null
    if (pr) readings.set('linked-pr', pr)
    if (usage) readings.set('usage', usage)
  }
  // A pin or another plugin's item: the person asked for it, so it takes room before any shortcut.
  const pinSegment = (id: string): OmniSegment | null => {
    const commandId = pinnedCommandId(id)
    const name = live.pinned?.get(commandId)
    return name && commands.includes(commandId)
      ? { action: `command:${commandId}`, text: `${glyph('omni-bar-pin' as OmniItemId)} ${name.length > 16 ? `${name.slice(0, 15)}…` : name}`, title: name }
      : null
  }
  if (width >= READING_MIN_COLUMNS) {
    // Any number may be asked for, so each must fit what the fixed parts leave. A search box
    // alone shrinks further than a repository or session reading can.
    const flexibleReserve = enabled.includes('repository') || enabled.includes('session') ? 30 : enabled.includes('search-box') ? 16 : 0
    let room =
      width -
      (quiet ? 0 : attention.text.length) -
      commandsSegment.text.length -
      4 -
      (enabled.includes('history') ? 6 : 0) -
      (spaces ? spaces.text.length + 2 : 0) -
      stopCells -
      waitingMenu.length * 3 -
      flexibleReserve -
      [...readings.values()].reduce((sum, segment) => sum + segment.text.length + 2, 0)
    for (const id of enabled) {
      let segment: OmniSegment | null = null
      if (isPinnedId(id)) segment = pinSegment(id)
      else if (isContributedId(id)) {
        const found = live.items?.get(id)
        if (found)
          segment = {
            action: `bar:${found.item.key}`,
            text: `${found.item.glyph} ${found.reading.text}`,
            tone: found.reading.tone,
            title: found.reading.detail ?? found.item.label,
          }
      }
      if (!segment || segment.text.length + 2 > room) continue
      room -= segment.text.length + 2
      readings.set(id, segment)
    }
  }
  const readingCells = [...readings.values()].reduce((sum, segment) => sum + segment.text.length + 2, 0)
  const candidate = (id: OmniLayoutId): OmniSegment | null => {
    if (id === 'history') return null
    if (id === 'stop') return stop
    if (id === 'linked-pr' || id === 'usage' || isContributedId(id) || isPinnedId(id)) return readings.get(id) ?? null
    if (id === 'search-box')
      return { action: 'search', text: `${glyph(id)} ${snapshot.sessionTitle ? `${snapshot.sessionTitle} — ${project}` : `Search sessions — ${project}`}` }
    if (id === 'repository') return { action: 'repository', text: `${glyph('repository')} ${repository}` }
    if (id === 'session')
      return width >= 100
        ? {
            action: 'session',
            text:
              `${glyph('session')} ` +
              [snapshot.provider, snapshot.sessionTitle, `${snapshot.running ? '● ' : ''}${snapshot.activity}`, elapsed].filter(Boolean).join(' · '),
          }
        : null
    if (id === 'spaces') return spaces
    if (id === 'attention') return quiet ? null : attention
    if (id === 'new-session') return { action: 'new-session', text: `${glyph(id)} New` }
    return commands.includes(id) ? { action: id, text: `${glyph(id)} ${label(id)}` } : null
  }
  // Repository, activity, attention and commands are kept; shortcuts take what is left after those, in the user's order.
  // Room is held for the repository and activity only while the layout shows them.
  const contextReserve = enabled.includes('repository') || enabled.includes('session') ? 90 : enabled.includes('search-box') ? 30 : 0
  let budget =
    width -
    (quiet ? 0 : attention.text.length) -
    commandsSegment.text.length -
    4 -
    contextReserve -
    (enabled.includes('history') ? 6 : 0) -
    (spaces ? spaces.text.length + 2 : 0) -
    readingCells -
    stopCells -
    waitingMenu.length * 3
  // Beside the repository while it is shown: what else can be done about its state.
  const gitMenu: OmniSegment | null =
    git && width >= READING_MIN_COLUMNS && commands.includes('omni-bar-git')
      ? { action: 'omni-bar-git', text: glyph('omni-bar-git' as OmniItemId), title: 'Git actions' }
      : null
  if (gitMenu && enabled.includes('repository')) budget -= 3
  const out: OmniSegment[] = []
  for (const id of enabled) {
    if (id === 'history') {
      out.push(...history)
      continue
    }
    const segment = candidate(id)
    if (!segment) continue
    if (id === 'attention') {
      out.push(...attentionSegments)
      continue
    }
    if (isCommandAction(segment.action) || segment.action === 'new-session') {
      const cells = segment.text.length + 2
      if (budget < cells) continue
      budget -= cells
    }
    out.push(segment)
    if (id === 'repository' && gitMenu) out.push(gitMenu)
  }
  return [...out, commandsSegment]
}
