import type { GitSummary } from '../gitProvider'
import type { ViewIconSet } from '../../tui/viewSpec'

/** Read-only shell context; actions stay with the host that owns focus and navigation. */
export type ShellOverviewAction = 'repository' | 'session' | 'spaces' | 'attention' | 'commands' | 'new-session'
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
  /** Present when the host can open the Spaces manager, including before the first Space is created. */
  readonly spaces?: { readonly name?: string; readonly workspace?: string }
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
export type PluginShellOverview = {
  /** Sessions the host lists now, newest first; read only when asked. */
  readonly listSessions?: () => readonly ShellOverviewSession[]
  readonly currentSession?: () => ShellOverviewSession | null
  readonly openSession?: (session: ShellOverviewSession) => void
  readonly snapshot: ShellOverviewSnapshot
  /** Icon preference of the active OpenTUI view, including Studio drafts. */
  readonly terminalIconSet?: ViewIconSet
  readonly readGit: (cwd: string) => Promise<GitSummary | null>
  readonly run: (action: ShellOverviewAction) => void
  /** Enabled, available plugin commands. Widgets choose their own shortcuts. */
  readonly commands?: {
    readonly ids: readonly string[]
    readonly run: (id: string) => void
  }
}
