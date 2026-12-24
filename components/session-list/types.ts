import type { DashboardTab } from '@/components/viewer-navigation/model'
import type { SessionMetadataCallbacks } from '@/components/session-catalog/actions'
import type { ProviderInstanceSummary, ProviderSelection, Session } from '@/lib/types'

export type SessionTeamAttention = { waiting: number; finished: number }

export type SessionListProps = {
  quietMode?: boolean
  sessions: Session[]
  loading: boolean
  error: string | null
  provider: ProviderSelection
  providerInstanceId: string
  providerInstances: ProviderInstanceSummary[]
  switchingProvider: boolean
  selectedId: string | null
  selectedProject: string | null
  selectedDashboard?: DashboardTab | null
  /** Teammate attention per `provider:sessionId`, from /api/agent-protocol/attention. */
  /** The reader's open tabs, for the "Open transcripts" filter. */
  openSessions?: readonly Session[]
  teamAttention?: Record<string, SessionTeamAttention>
  scrollToSessionRequest?: { sessionKey: string; requestId: number } | null
  onSelect: (session: Session) => void
  onSelectProject: (projectDir: string, projectName: string, sessions: Session[]) => void
  onRename: SessionMetadataCallbacks['onRename']
  onTag: SessionMetadataCallbacks['onTag']
  onChangeProvider: (provider: ProviderSelection, providerInstanceId?: string) => void
  scopeMode: 'all' | 'project'
  scopeProjectName: string | null
  canScopeToProject: boolean
  includeWorktrees: boolean
  onChangeScope: (mode: 'all' | 'project') => void
  onToggleWorktrees: (include: boolean) => void
  onOpenCommandPalette: () => void
  onOpenCoordinator: (runId?: string) => void
  canOpenGit: boolean
  onOpenGit: () => void
  onNewSession?: () => void
  onNewScratchSession?: () => void
  creatingSession?: boolean
  /** The SPACES section, drawn at the top of the rail's content (shared with the terminal app). */
  spacesSlot?: import('react').ReactNode
}

export type CollapsedPanel = 'sessions' | 'provider' | 'search' | 'project' | 'filters' | 'overview'
