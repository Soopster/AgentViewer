import type { ShellOverviewBarItem } from './barItems'
import type { PrActionable } from '../github/prWork'
import type { GitSummary } from '../gitProvider'
import type { ViewIconSet } from '../../tui/viewSpec'

/** Read-only shell context; actions stay with the host that owns focus and navigation. */
export type ShellOverviewAction = 'repository' | 'session' | 'spaces' | 'attention' | 'commands' | 'new-session'
/** A session blocked on the person. One entry per session. */
export type ShellOverviewWaiting = { readonly key: string; readonly title: string; readonly detail?: string }
/** What the selected session has used. A reading the host does not have is left out. */
export type ShellOverviewUsage = { readonly contextPercent?: number; readonly costUsd?: number; readonly limit?: ShellOverviewLimit }
/** The plan window closest to its limit. */
export type ShellOverviewLimit = { readonly label: string; readonly percent: number }
export type ShellOverviewPr = PrActionable & { readonly number: number }
/** The selected session's linked pull request. Reading it runs `gh`, so it is only watched while shown. */
export type ShellOverviewPullRequest = {
  /** Changes when the pull request does, so a watcher knows to start again. */
  readonly id: string
  readonly watch: (listener: (detail: ShellOverviewPr | null) => void) => () => void
  /** Does the next step: a prompt in the composer, or the review surface. */
  readonly act: () => void
}

export type ShellOverviewSnapshot = {
  readonly cwd: string
  readonly sessionKey: string | null
  readonly sessionTitle: string | null
  readonly provider?: string
  readonly activity: string
  readonly running: boolean
  readonly startedAt: number | null
  readonly runningCount: number
  readonly attentionCount: number
  readonly waiting?: readonly ShellOverviewWaiting[]
  readonly usage?: ShellOverviewUsage
  /** Present when the host can open the Spaces manager, including before the first Space is created. */
  readonly spaces?: { readonly id?: string; readonly name?: string; readonly workspace?: string }
}
export type ShellOverviewSession = {
  readonly key: string
  readonly title: string
  readonly project: string
  readonly provider?: string
  /** The host's own handle for reopening it, even once no list holds it. */
  readonly target?: unknown
  /** The host workspace it was seen in, where the host has them. */
  readonly workspaceId?: string
}
/** A session whose history matched, with the text that did. */
export type ShellOverviewHistoryHit = { readonly session: ShellOverviewSession; readonly snippet: string }
export type PluginShellOverview = {
  /** Present when the host can stop the selected session's running turn. */
  readonly stop?: () => void
  readonly copyText?: (text: string) => void
  /** Puts text in the composer; nothing is sent. */
  readonly insertText?: (text: string) => void
  /** Project files matching the words, as paths relative to the working directory. */
  readonly searchFiles?: (query: string) => Promise<readonly string[]>
  readonly openFile?: (path: string) => void
  /** Full-text search over indexed session history. */
  readonly searchHistory?: (query: string) => Promise<readonly ShellOverviewHistoryHit[]>
  /** Sessions the host lists now, newest first; read only when asked. */
  readonly listSessions?: () => readonly ShellOverviewSession[]
  readonly currentSession?: () => ShellOverviewSession | null
  readonly openSession?: (session: ShellOverviewSession) => void
  readonly snapshot: ShellOverviewSnapshot
  readonly openWaiting?: (key: string) => void
  /** Segments other plugins and mods offer. */
  readonly barItems?: readonly ShellOverviewBarItem[]
  readonly pullRequest?: ShellOverviewPullRequest
  /** For a host that has to fetch plan limits rather than hold them. */
  readonly watchLimit?: { readonly id: string; readonly watch: (listener: (limit: ShellOverviewLimit | null) => void) => () => void }
  /** Icon preference of the active OpenTUI view, including Studio drafts. */
  readonly terminalIconSet?: ViewIconSet
  readonly readGit: (cwd: string) => Promise<GitSummary | null>
  readonly watchGit?: (cwd: string, listener: (summary: GitSummary | null) => void) => () => void
  readonly run: (action: ShellOverviewAction) => void
  /** Enabled, available plugin commands. Widgets choose their own shortcuts. */
  readonly commands?: {
    readonly ids: readonly string[]
    readonly run: (id: string) => void
    /**
     * Every command the host's palette can run, read only when asked (the Omni bar's `>` search).
     * An entry with its own `run` runs that way; otherwise through `run(id)` above.
     */
    readonly list?: () => readonly { readonly id: string; readonly label: string; readonly detail?: string; readonly run?: () => void }[]
  }
}
