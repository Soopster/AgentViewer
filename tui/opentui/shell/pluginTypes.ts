import type { LiveService } from './liveServices'
import type { ReactNode } from 'react'
import type { SyntaxStyle } from '@opentui/core'
import type { TuiSessionDetail } from '../../../lib/tui/service'
import type { PluginPlacement, PluginTarget } from '../../../lib/plugins/types'
import type { SelectionAskInput } from '../../../lib/selectionAsk'
import type { TuiThemeMode, TuiThemePalette } from '../../theme'
import type { TuiTranscriptCard } from '../../format'
import type { AgentProvider, ContextUsage, Session } from '../../../lib/types'
import type { ProtocolAgent, ProtocolRunSnapshot } from '../../../lib/agentProtocol'
import type { ThreadedMessage } from '../../../lib/threading'

export type TuiPluginKeyEvent = {
  name: string
  ctrl: boolean
  shift: boolean
  meta?: boolean
  option?: boolean
  sequence: string
  eventType?: 'press' | 'repeat' | 'release'
  repeated?: boolean
  raw?: string
  source?: 'raw' | 'kitty'
  super?: boolean
  hyper?: boolean
}

/**
 * How a view holds the keyboard as a panel or window. false: it does not.
 * true: its own text input has it; keys go to the view ahead of the global
 * shortcuts (only ⌃W/⌃N/⌃P/⌃T escape). 'input': a focused native <input> has
 * it; keys reach that input, Escape goes to the view, and in a window this
 * is ahead of the ⌃B prefix. 'terminal': a program (a shell) has it; every
 * key and paste goes to the view, ahead of the ⌃B prefix.
 */
export type TuiPluginCapture = boolean | 'input' | 'terminal'

/** Declared service values, resolved by the host for this view's target. */
export type TuiPluginServices = {
  notifications?: import('../../../lib/plugins/notifications').PluginNotifications
  'shell-overview'?: import('../../../lib/plugins/shellOverview').PluginShellOverview
  'run-launch'?: import('../../../lib/plugins/runLaunch').PluginRunLaunchService
  playbooks?: import('../../../lib/plugins/playbooks').PluginPlaybookService
  'daily-summary'?: import('../../../lib/plugins/dailySummary').PluginDailySummaryService
  'code-graph'?: import('../../../lib/plugins/codeGraph').CodeGraphService
  'line-cost'?: import('../../../lib/plugins/lineCost').PluginLineCostService
  panels?: import('../../../lib/panels/types').PanelService
  archive?: import('../../../lib/plugins/archive').ArchiveService
  'session-export'?: import('../../../lib/plugins/archive').SessionExportService
  comprehension?: import('../../../lib/plugins/comprehension').PluginComprehensionService
  multiplayer?: import('../../../lib/plugins/multiplayer').PluginMultiplayerService
  'whats-new'?: import('../../../lib/plugins/whatsNew').PluginWhatsNewService
  handoff?: import('../../../lib/plugins/handoff').PluginHandoffService
  bookmarks?: import('../../../lib/plugins/bookmarks').PluginBookmarksService
  schedules?: import('../../../lib/plugins/schedules').PluginSchedulesService
  pstack?: import('../../../lib/plugins/pstack').PluginPstackService
  'matt-skills'?: import('../../../lib/plugins/mattSkills').PluginMattSkillsService
  'spec-kit'?: import('../../../lib/plugins/specKit').PluginSpecKitService
  compound?: import('../../../lib/plugins/compound').PluginCompoundService
  beads?: import('../../../lib/plugins/beads').PluginBeadsService
  projects?: import('../../../lib/plugins/projects').PluginProjectsService
  'chief-of-staff'?: import('../../../lib/plugins/chiefOfStaff').PluginChiefOfStaffService
  /** The worktree task dialogs: naming a new task, and confirming a merge or discard. The host runs the git work. */
  'worktree-tasks'?: {
    readonly draft: string
    readonly setDraft: (value: string) => void
    readonly busy: boolean
    readonly submit: () => Promise<void>
    readonly cancel: () => void
    readonly pending: 'merge' | 'discard' | null
    readonly task: { readonly branch: string } | null
    readonly confirmPending: () => void
    readonly dismissPending: () => void
  }
  /** The View Studio's draft and the actions on it; the host keeps the draft (the transcript behind the studio draws with it) and the stored views. */
  'view-studio'?: {
    readonly draft: import('../../viewSpec').CustomView
    /** The stored view this draft edits, or null for a new one. */
    readonly saved: import('../../viewSpec').CustomView | null
    readonly layout: { readonly top: number; readonly width: number; readonly height: number }
    readonly density: import('../../theme').TuiDensity
    readonly change: (next: import('../../viewSpec').CustomView) => void
    readonly save: (asNew: boolean) => void
    readonly discard: () => void
    readonly remove: () => void
  }
  'activity-control'?: import('../../../lib/plugins/activityControl').PluginActivityControl
  'workspace-navigation'?: import('../../../lib/plugins/workspaceNavigation').PluginWorkspaceNavigation
  'session-navigation'?: import('../../../lib/plugins/bookmarks').PluginSessionNavigation
  provenance?: import('../../../lib/plugins/provenance').PluginProvenanceService
  'instructions-manager'?: import('../../../lib/plugins/instructionsManager').InstructionsManagerService
  'project-memory'?: import('../../../lib/plugins/projectMemory').ProjectMemoryService
  corrections?: import('../../../lib/corrections/types').CorrectionsService
  'skills-manager'?: import('../../../lib/plugins/skillsManager').SkillsManagerService
  'adaptive-ui'?: import('../../../lib/plugins/adaptiveUi').AdaptiveUiService
  'plan-review'?: import('../../../lib/plugins/planReview').PlanReviewService
  proof?: import('../../../lib/plugins/proof').ProofService
  'model-runs'?: import('../../../lib/plugins/modelRuns').ModelRunsService
  'second-opinion'?: import('../../../lib/plugins/secondOpinion').SecondOpinionService
  advisor?: import('../../../lib/plugins/advisor').AdvisorService
  'focus-mode'?: import('../../../lib/plugins/focusMode').FocusService
  'open-in-ide'?: import('../../../lib/plugins/openInIde').PluginIdeService
  'time-machine'?: import('../../../lib/plugins/timeMachine').TimeMachineService
  checkpoints?: import('../../../lib/plugins/checkpoints').PluginCheckpointsService
  'session-insights'?: import('../../../lib/plugins/sessionInsights').PluginSessionInsightsService
  'session-tabs'?: import('../../../lib/plugins/sessionTabs').PluginSessionTabs
  'remote-access'?: import('../../../lib/plugins/remoteAccess').PluginRemoteAccessService
  messaging?: import('../../../lib/plugins/messaging').PluginMessagingService
  'subagent-transcript'?: {
    readonly label: string
    readonly agentId: string
    readonly load: (signal: AbortSignal) => Promise<import('../../../tui/format').TuiTranscriptCard[]>
  }
  'session-transcript'?: {
    readonly detail: TuiSessionDetail | null
    readonly status: 'loading' | 'ready' | 'error' | 'gone'
  }
  repository?: {
    readonly cwd: string
    /** Scopes turn lists to one session; null means every turn in the repository. */
    readonly sessionId: string | null
    /** What the host calls this repository view, when it is not the reader's. */
    readonly label?: string
  }
  composer?: {
    /** Insert a prompt at the cursor, separating it from existing text with a newline. */
    readonly insertPrompt?: (text: string) => void
    /** Append a review note to the composer the user is writing in; `notice` replaces the host's confirmation. */
    readonly appendDiffNote: (prompt: string, notice?: string) => void
    /** Hand lines to an agent with what to do with them. */
    readonly askAboutSelection?: (request: SelectionAskInput) => void
    /** Insert text at the composer's cursor and give it the keyboard; `notice` replaces the host's confirmation. */
    readonly insertText?: (text: string, notice?: string) => void
    /** What the user has typed into the composer, read when asked. */
    readonly readDraft?: () => string
    /** The commands the provider reports for this session, built-ins flagged; read when asked. */
    readonly liveCommands?: () => readonly import('../../../lib/slashCommands').SlashCommandSuggestion[]
    /** Append a prompt to the composer and hand it the keyboard, saying so with `notice`. */
    readonly appendPrompt?: (prompt: string, notice: string) => void
  }
  clipboard?: {
    readonly write: (text: string) => Promise<void>
    readonly read?: () => Promise<string>
  }
  notices?: {
    readonly show: (kind: 'info' | 'error', text: string, durationMs?: number) => void
  }
  'file-history'?: {
    /** Opens over the asking view, or as a window beside the layout when `where` says so. */
    readonly open: (path: string, where?: 'overlay' | 'window') => void
  }
  'open-file'?: {
    readonly open: (path: string, line?: number | null) => void
  }
  'directory-picker'?: {
    /** Called with the chosen directory; the host closes the view. */
    readonly choose: (path: string) => void
  }
  'scroll-preferences'?: {
    readonly velocity: boolean
    readonly toggleVelocity: () => void
  }
  /** Resolved by the host for the view's target. */
  session?: {
    readonly session: Session | null
  }
  /** Resolved by the host: empty unless the target is the session whose turn is streaming. */
  'live-transcript'?: import('../../../lib/plugins/tasks').PluginLiveTranscript
  'task-control'?: import('../../../lib/plugins/tasks').PluginTaskControl
  'session-diagnostics'?: import('../../../lib/plugins/diagnostics').PluginSessionDiagnosticsService
  'channel-bridge'?: {
    readonly routed: boolean
    readonly toggleRoute: () => void
    readonly accentColor: string
  }
  'ide-bridge'?: {
    readonly routed: boolean
    readonly toggleRoute: () => void
    readonly accentColor: string
    /** Deliver a diff-review comment into the composer. */
    readonly sendComment: (text: string) => void
  }
  'browser-location'?: {
    /** URLs opened from any browser view, newest first. */
    readonly recent: readonly string[]
    readonly opened: (url: string) => void
  }
  'window-selection'?: {
    /** What this window showed before it last remounted (a move to another layout row). */
    readonly initial: string | null
    readonly changed: (id: string | null) => void
  }
  /** What a coordination view asks the host to do; the runs themselves are the host's. */
  coordination?: {
    /** The run the control center opens on (a run just started); null for the latest. */
    readonly initialRunId: string | null
    /** An agent's transcript in the reader, or a notice saying why it has none. */
    readonly openAgentSession: (agent: ProtocolAgent) => void
    /** These agents' transcripts in panes beside the reader, in priority order. */
    readonly watchAgentSessions: (agents: ProtocolAgent[]) => void
    /** The run's lead in the reader with its teammates beside it. */
    readonly watchRun: (snapshot: ProtocolRunSnapshot) => void
    /** Open the host's new-run setup. */
    readonly revealRun?: (snapshot: ProtocolRunSnapshot) => void
    readonly copyJoinCommand: (runId: string) => void
  }
  'session-fleet'?: {
    readonly sessions: Session[]
    readonly activity: ReadonlyMap<string, 'needs-input' | 'running' | 'waiting'>
    readonly alerts: readonly TuiFleetAlert[]
    /** The selected session, and its loaded detail once that detail is the selected session's. */
    readonly selected: Session | null
    readonly selectedCards: TuiTranscriptCard[] | null
    readonly selectedContext: ContextUsage | null
    readonly selectedModel: string | null
    readonly selectedMessageCount: number | null
    /** The open tabs in strip order, for the Tab manager: pin, move and close act on the host's strip. */
    readonly tabs?: {
      readonly sessions: readonly Session[]
      readonly pinned: ReadonlySet<string>
      readonly selectedKey: string | null
      /** Pinned tabs on a dedicated row above the strip, and the switch for it. */
      readonly row: boolean
      readonly toggleRow: () => boolean
      readonly togglePin: (session: Session) => boolean
      readonly move: (session: Session, delta: -1 | 1) => void
      readonly close: (session: Session) => void
    }
    /** Select a session without leaving the view. */
    readonly select: (session: Session) => void
    /** Select a session and give the reader the keyboard. */
    readonly open: (session: Session) => void
    /** Open what an alert is about; false when the alert is gone. */
    readonly openAlert: (alertKey: string) => boolean
  }
  themes?: {
    readonly mode: TuiThemeMode
    /** Whether `mode` is on the light side, as the theme menu groups it. */
    readonly light: boolean
    readonly choose: (mode: TuiThemeMode) => void
    /** The theme to restore when a preview is cancelled; null outside the theme menu. */
    readonly origin: TuiThemeMode | null
    /** Show a theme without choosing it (the menu's arrows). */
    readonly preview: (mode: TuiThemeMode) => void
    /** Restore the origin and close the menu. */
    readonly cancel: () => void
    /** Whether the theme follows the terminal's light/dark report. */
    readonly following: boolean
    readonly toggleFollow: () => void
    readonly showBorders: boolean
    readonly toggleBorders: () => void
  }
}

/** Something blocked on a person, as the attention inbox lists it. */
export type TuiFleetAlert = {
  readonly key: string
  readonly sessionKey: string
  readonly provider: AgentProvider
  readonly sessionTitle: string
  readonly title: string
  readonly detail?: string
  readonly needsInput: boolean
  readonly createdAt: number
}

/** Services a host hands over as values; the transcript and repository it resolves itself. */
type HostServices = Omit<TuiPluginServices, 'session-transcript' | 'repository' | 'session' | 'live-transcript'>
/** What the host offers. One that changes while the app runs is a `LiveService`, so the bag itself does not. */
export type TuiProvidedPluginServices = { readonly [Id in keyof HostServices]: HostServices[Id] | LiveService<HostServices[Id]> }

/** A key handler returns false for a key it did not use, so the host may route it on. */
export type TuiPluginKeyHandler = (key: TuiPluginKeyEvent) => boolean | void

/** Everything a TUI plugin view receives. Never the root's state or setters. */
export type TuiPluginViewProps = {
  readonly pluginId: string
  readonly surfaceId: string
  /** Stable across placements: overlay → window → tab keep one instance. */
  readonly instanceId: string
  readonly placement: PluginPlacement
  readonly target: PluginTarget
  readonly services: TuiPluginServices
  readonly theme: TuiThemePalette
  /** The host's accent for titles and selection (the composer's provider colour). */
  readonly accent: string
  /** Code highlighting styles, bound to this renderer's scene. */
  readonly syntaxStyle: SyntaxStyle | null
  readonly width: number
  readonly height: number
  readonly focused: boolean
  /** The layer an overlay draws at; its scrim is one below. */
  readonly zIndex: number
  /** Scoped state for this instance; survives placement moves, not closing. */
  readonly useState: <T>(name: string, initial: T) => [T, (next: T | ((previous: T) => T)) => void]
  /** Undo work (timers, subscriptions) when the instance is disposed. */
  readonly onDispose: (cleanup: () => void) => () => void
  readonly registerKeys: (handler: TuiPluginKeyHandler | null) => void
  /**
   * Whether the view's own input has the keyboard (TuiPluginCapture): true
   * routes keys to it ahead of the global shortcuts in a panel or window
   * (only ⌃W/⌃N/⌃P/⌃T escape); 'input' and 'terminal' are a shell pane's.
   */
  readonly setCapture: (capture: TuiPluginCapture) => void
  /** Run another plugin's or the host's command by id; false when nothing claimed it. */
  readonly runCommand: (commandId: string) => boolean
  readonly close: () => void
  /** Present in an overlay that may break out into a window. */
  readonly detach?: () => void
}

export type TuiPluginView = (props: TuiPluginViewProps) => ReactNode

/** What a TUI widget receives: the width it may use in its slot, and the screen. */
export type TuiPluginWidgetProps = {
  readonly zIndex?: number
  readonly runCommand?: (id: string) => void
  readonly services?: Pick<TuiPluginServices, 'shell-overview' | 'notifications' | 'proof' | 'plan-review' | 'repository' | 'schedules' | 'focus-mode'>
  readonly theme: TuiThemePalette
  readonly width: number
  readonly height: number
  readonly slot: import('../../../lib/plugins/types').PluginWidgetSlot
}
export type TuiPluginWidget = (props: TuiPluginWidgetProps) => ReactNode
