'use client'

// The palette's own actions, built where both the palette and the Omni bar can reach them:
// the palette mounts only while open, so `PaletteActionsPublisher` keeps a copy for the Omni
// bar's `>` search (`readPublishedPaletteActions`).
import { useEffect, useMemo, useState } from 'react'
import {
  BarChart3,
  Bot,
  Database,
  FolderOpen,
  LayoutGrid,
  Fullscreen,
  Layers3,
  Maximize2,
  Minimize2,
  PanelLeftOpen,
  PanelRight,
  PanelRightOpen,
  Puzzle,
  RefreshCw,
  SlidersHorizontal,
  SquareTerminal,
  UsersRound,
} from 'lucide-react'
import { SidebarGlyph, useSidebar } from '@/components/ui/sidebar'
import { LEGACY_SESSION_PROVIDER } from '@/lib/extensions/providers/catalog'
import { listPluginCommands } from '@/lib/plugins/catalog'
import { dispatchPluginCommand } from '@/lib/plugins/commandBus'
import { useDisabledPlugins } from '@/lib/plugins/useDisabledPlugins'
import { RIGHT_PANEL_SURFACE_KINDS, surfaceKindDescription, surfaceKindLabel, surfaceKindShortcut } from '@/lib/rightPanel'
import type { ProviderSelection } from '@/lib/types'
import type { CommandPaletteProps, PaletteItem } from './types'

export type PaletteActionsInput = Omit<CommandPaletteProps, 'open' | 'onOpenChange' | 'sessions' | 'onSelectSession' | 'onSelectProject'>
type IndexRebuild = { readonly status: string; readonly message?: string }
export type PaletteIndexRebuild = { readonly indexRebuild: IndexRebuild; readonly rebuildSearchIndex: () => void | Promise<void> }

/** Outside the palette there is nowhere to show progress, so the rebuild just starts. */
function useDetachedIndexRebuild(): PaletteIndexRebuild {
  const [indexRebuild, setIndexRebuild] = useState<IndexRebuild>({ status: 'idle' })
  return useMemo(
    () => ({
      indexRebuild,
      rebuildSearchIndex: () => {
        setIndexRebuild({ status: 'running' })
        void fetch('/api/session-index/rebuild', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: 'all', includeWorktrees: true }),
        }).then(
          (response) => setIndexRebuild({ status: response.ok ? 'done' : 'error' }),
          () => setIndexRebuild({ status: 'error' }),
        )
      },
    }),
    [indexRebuild],
  )
}

export function usePaletteActions(input: PaletteActionsInput, index: PaletteIndexRebuild): PaletteItem[] {
  const {
    selectedSession,
    selectedProject,
    provider,
    providerInstanceId,
    providerInstances,
    scopeMode,
    scopeProjectName,
    includeWorktrees,
    messagePaneCollapsed,
    messageViewMaximized,
    messageViewFullscreen,
    canMaximizeMessageView,
    canOpenGit,
    onChangeProvider,
    onChangeScope,
    onToggleWorktrees,
    onToggleMessagePane,
    rightPanelOpen,
    rightPanelAvailability,
    onToggleRightPanel,
    onOpenRightPanelSurface,
    onToggleMessageViewMaximized,
    onEnterMessageViewFullscreen,
    onOpenPlugins,
    spacesCommands,
  } = input
  const { indexRebuild, rebuildSearchIndex } = index
  const disabledPlugins = useDisabledPlugins()
  const { state: sidebarState, toggleSidebar } = useSidebar()
  const sidebarAction =
    sidebarState === 'expanded'
      ? {
          id: 'toggle-sidebar',
          label: 'Collapse sidebar',
          description: 'Hide the session list',
          icon: <SidebarGlyph size={16} />,
        }
      : {
          id: 'toggle-sidebar',
          label: 'Expand sidebar',
          description: 'Show the session list',
          icon: <SidebarGlyph size={16} />,
        }

  return useMemo(() => {
    const items: PaletteItem[] = [
      {
        id: 'rebuild-search-index',
        label: indexRebuild.status === 'running' ? 'Rebuilding search index' : 'Rebuild search index',
        description: indexRebuild.message ?? 'Clear and rebuild indexed message search from all available sessions',
        icon: indexRebuild.status === 'running' ? <RefreshCw size={16} /> : <Database size={16} />,
        shortcut: indexRebuild.status === 'done' ? 'Done' : indexRebuild.status === 'error' ? 'Error' : undefined,
        active: indexRebuild.status === 'running',
        group: 'actions',
        keywords: ['search', 'index', 'cache', 'rebuild', 'refresh', 'analytics', 'messages', 'sessions'],
        score: 0,
        closeOnRun: false,
        run: () => {
          void rebuildSearchIndex()
        },
      },
      // Feature plugins' commands, run by whichever view owns their target.
      ...listPluginCommands('web')
        .filter((command) => !disabledPlugins.has(command.pluginId))
        .filter((command) => command.requires !== 'session' || (selectedSession && !selectedProject))
        .filter((command) => !command.providers || (selectedSession && command.providers.includes(selectedSession.provider ?? LEGACY_SESSION_PROVIDER)))
        .map((command): PaletteItem => ({
          id: `plugin:${command.id}`,
          label: command.label,
          description: command.requires === 'session' && selectedSession ? `For ${selectedSession.title || selectedSession.sessionId}` : command.label,
          icon: command.category === 'Coordination' ? <UsersRound size={16} /> : <BarChart3 size={16} />,
          group: 'actions',
          keywords: [...(command.keywords ?? []), command.pluginId],
          score: 0,
          run: () => {
            dispatchPluginCommand(command.id)
          },
        })),
      {
        id: 'open-cross-session-analytics',
        label: 'Open cross-session analytics',
        description: 'Aggregate metrics across every persisted session',
        icon: <BarChart3 size={16} />,
        group: 'actions',
        keywords: ['analytics', 'stats', 'cost', 'tokens', 'dashboard', 'metrics', 'history', 'all sessions'],
        score: 0,
        run: () => {
          if (typeof window !== 'undefined') window.location.href = '/analytics'
        },
      },
      {
        id: 'open-terminal',
        label: 'Open embedded terminal',
        description: 'Run the Brumby TUI inside the app',
        icon: <SquareTerminal size={16} />,
        group: 'actions',
        keywords: ['terminal', 'tui', 'shell', 'console', 'cli', 'claude'],
        score: 0,
        run: () => {
          if (typeof window !== 'undefined') window.location.href = '/terminal'
        },
      },
      {
        id: sidebarAction.id,
        label: sidebarAction.label,
        description: sidebarAction.description,
        icon: sidebarAction.icon,
        shortcut: 'Ctrl B',
        group: 'actions',
        keywords: ['sidebar', 'collapse', 'expand', 'session list', 'panel'],
        score: 0,
        run: toggleSidebar,
      },
      {
        id: 'toggle-message-pane',
        label: messagePaneCollapsed ? 'Expand message pane' : 'Collapse message pane',
        description: 'Show or hide the transcript area',
        icon: messagePaneCollapsed ? <PanelRightOpen size={16} /> : <PanelLeftOpen size={16} />,
        group: 'actions',
        keywords: ['message', 'pane', 'transcript', 'expand', 'collapse'],
        score: 0,
        run: onToggleMessagePane,
      },
      {
        id: 'toggle-right-panel',
        label: rightPanelOpen ? 'Hide right panel' : 'Show right panel',
        description: 'Open surfaces beside the transcript',
        icon: <PanelRight size={16} />,
        shortcut: 'Ctrl B',
        group: 'actions',
        keywords: ['right', 'panel', 'surface', 'sidebar', 'dock', 'browser', 'terminal'],
        score: 0,
        run: onToggleRightPanel,
      },
      ...RIGHT_PANEL_SURFACE_KINDS.filter((kind) => rightPanelAvailability[kind]).map((kind) => ({
        id: `right-panel-${kind}`,
        label: `Open ${surfaceKindLabel(kind).toLowerCase()} in the right panel`,
        description: surfaceKindDescription(kind),
        icon: <PanelRight size={16} />,
        shortcut: surfaceKindShortcut(kind),
        group: 'actions' as const,
        keywords: ['right', 'panel', 'surface', kind, surfaceKindLabel(kind).toLowerCase()],
        score: 0,
        run: () => onOpenRightPanelSurface(kind),
      })),
      {
        id: 'toggle-message-view-maximized',
        label: messageViewMaximized ? 'Restore app chrome' : 'Maximize transcript',
        description: canMaximizeMessageView
          ? messageViewMaximized
            ? 'Show the sidebar and transcript controls'
            : 'Show only the message transcript and composer'
          : 'Select a session first',
        icon: messageViewMaximized ? <Minimize2 size={16} /> : <Maximize2 size={16} />,
        shortcut: messageViewMaximized ? 'Esc' : undefined,
        active: messageViewMaximized,
        group: 'actions',
        keywords: ['maximize', 'maximise', 'restore', 'chrome', 'transcript', 'composer', 'focus'],
        score: 0,
        run: () => {
          if (canMaximizeMessageView) onToggleMessageViewMaximized()
        },
      },
      {
        id: 'toggle-message-view-fullscreen',
        label: messageViewFullscreen ? 'Exit fullscreen' : 'Enter fullscreen',
        description: canMaximizeMessageView
          ? messageViewFullscreen
            ? 'Return to the normal app window'
            : 'Hide browser and app chrome around the transcript'
          : 'Select a session first',
        icon: messageViewFullscreen ? <Minimize2 size={16} /> : <Fullscreen size={16} />,
        shortcut: messageViewFullscreen ? 'Esc' : undefined,
        active: messageViewFullscreen,
        group: 'actions',
        keywords: ['fullscreen', 'full screen', 'focus', 'chrome', 'transcript', 'composer'],
        score: 0,
        run: () => {
          if (!canMaximizeMessageView) return
          if (messageViewFullscreen) onToggleMessageViewMaximized()
          else onEnterMessageViewFullscreen()
        },
      },
      {
        id: 'open-plugins',
        label: 'Plugins',
        description: 'Turn features such as Git and Analytics on or off',
        icon: <Puzzle size={16} />,
        group: 'actions',
        keywords: ['plugins', 'extensions', 'features', 'enable', 'disable', 'settings'],
        score: 0,
        run: onOpenPlugins,
      },
      ...(spacesCommands
        ? [
            {
              id: 'workspace-overview',
              label: 'Workspace overview',
              description: 'See every workspace at once and what is open in each',
              shortcut: 'Alt+Shift+↑',
              keywords: ['overview', 'workspaces', 'spaces', 'sessions', 'windows', 'all', 'map'],
              run: spacesCommands.openOverview,
            },
            {
              id: 'spaces-switcher',
              label: 'Spaces and workspaces',
              description: 'Switch, add, rename, reorder or close spaces and workspaces',
              shortcut: 'Ctrl+Shift+S',
              keywords: ['spaces', 'workspaces', 'switch', 'manager', 'projects'],
              run: spacesCommands.openManager,
            },
            {
              id: 'workspace-new',
              label: 'New workspace',
              description: 'Add a workspace to the current space',
              keywords: ['workspace', 'new', 'add', 'tab'],
              run: spacesCommands.newWorkspace,
            },
            {
              id: 'space-new',
              label: 'New space',
              description: 'Add a space for a project directory',
              keywords: ['space', 'new', 'add', 'project', 'folder'],
              run: spacesCommands.newSpace,
            },
            {
              id: 'workspace-next',
              label: 'Next workspace',
              description: 'Show the next workspace in this space',
              shortcut: 'Alt+Shift+→',
              keywords: ['workspace', 'next', 'switch'],
              run: () => spacesCommands.stepWorkspace(1),
            },
            {
              id: 'workspace-previous',
              label: 'Previous workspace',
              description: 'Show the previous workspace in this space',
              shortcut: 'Alt+Shift+←',
              keywords: ['workspace', 'previous', 'switch'],
              run: () => spacesCommands.stepWorkspace(-1),
            },
          ].map((item): PaletteItem => ({ ...item, icon: <LayoutGrid size={16} />, group: 'actions', score: 0 }))
        : []),
      {
        id: 'scope-all',
        label: 'Show all projects',
        description: 'Clear the project scope filter',
        icon: <Layers3 size={16} />,
        shortcut: 'All',
        active: scopeMode === 'all',
        group: 'actions',
        keywords: ['scope', 'all', 'projects', 'filter'],
        score: 0,
        run: () => onChangeScope('all'),
      },
      {
        id: 'scope-current',
        label: 'Scope to current project',
        description: scopeProjectName ? `Focus on ${scopeProjectName}` : 'Focus on the selected project',
        icon: <FolderOpen size={16} />,
        shortcut: 'Project',
        active: scopeMode === 'project',
        group: 'actions',
        keywords: ['scope', 'project', 'current', 'focus'],
        score: 0,
        run: () => onChangeScope('project'),
      },
      {
        id: 'worktrees-toggle',
        label: includeWorktrees ? 'Hide worktrees' : 'Show worktrees',
        description: 'Include or exclude worktree sessions in project views',
        icon: <SlidersHorizontal size={16} />,
        shortcut: includeWorktrees ? 'On' : 'Off',
        group: 'actions',
        keywords: ['worktree', 'worktrees', 'project', 'filter'],
        score: 0,
        run: () => onToggleWorktrees(!includeWorktrees),
      },
    ]

    for (const item of [
      ...providerInstances.map((instance) => ({
        provider: instance.provider as ProviderSelection,
        providerInstanceId: instance.id,
        label: instance.displayName,
        description: `Use the ${instance.displayName} provider instance`,
      })),
      {
        provider: 'all' as ProviderSelection,
        providerInstanceId: 'all',
        label: 'All providers',
        description: 'Show sessions from every provider instance',
      },
    ]) {
      const active = provider === item.provider && providerInstanceId === item.providerInstanceId
      items.push({
        id: `provider:${item.providerInstanceId}`,
        label: item.label,
        description: item.description,
        icon: <Bot size={16} />,
        shortcut: active ? 'Active' : undefined,
        active,
        group: 'actions',
        keywords: ['provider', item.provider, item.providerInstanceId, item.label.toLowerCase(), 'switch'],
        score: 0,
        run: () => onChangeProvider(item.provider, item.providerInstanceId),
      })
    }

    return items
  }, [
    rightPanelOpen,
    rightPanelAvailability,
    onToggleRightPanel,
    onOpenRightPanelSurface,
    canMaximizeMessageView,
    canOpenGit,
    includeWorktrees,
    indexRebuild.message,
    indexRebuild.status,
    messagePaneCollapsed,
    messageViewFullscreen,
    messageViewMaximized,
    onChangeProvider,
    onChangeScope,
    onEnterMessageViewFullscreen,
    onOpenPlugins,
    spacesCommands,
    disabledPlugins,
    onToggleMessagePane,
    onToggleMessageViewMaximized,
    onToggleWorktrees,
    provider,
    providerInstanceId,
    providerInstances,
    rebuildSearchIndex,
    scopeMode,
    scopeProjectName,
    selectedProject,
    selectedSession,
    sidebarAction,
    toggleSidebar,
  ])
}

export type PublishedPaletteAction = { readonly id: string; readonly label: string; readonly detail: string; readonly run: () => void }
let published: readonly PublishedPaletteAction[] = []

/** The palette's actions as of the last render, read when the Omni bar searches commands. */
export function readPublishedPaletteActions(): readonly PublishedPaletteAction[] {
  return published
}

/** Renders nothing; keeps the published actions current. Must sit inside the sidebar provider. */
export function PaletteActionsPublisher(props: PaletteActionsInput) {
  const actions = usePaletteActions(props, useDetachedIndexRebuild())
  useEffect(() => {
    published = actions.map((item) => ({
      id: item.id,
      label: item.label,
      detail: item.shortcut ? `${item.description} · ${item.shortcut}` : item.description,
      run: () => {
        void item.run()
      },
    }))
  }, [actions])
  useEffect(
    () => () => {
      published = []
    },
    [],
  )
  return null
}
