/** @jsxImportSource @opentui/react */
import { SpanText } from './SpanText'
import { steady } from '../../lib/plugins/steady'
import { KeyHints } from './mouseKeys'
import { sidebarQuietColor } from './app/SidebarChrome'
import { mixHexColor } from './app/transcriptStyle'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { existsSync, statSync } from 'node:fs'
import { ScrollRows } from './ScrollRows'
import { fitText } from './textLayout'
import { workspaceWindowOverview, type OverviewWindow } from './workspaceOverviewData'
import { completeFolder, expandFolder } from '../../lib/spaces/folders'
import {
  NEW_SPACE_ID,
  firstMatch,
  fitPath,
  folderChoices,
  looksLikePath,
  newWorkspaceSpace,
  nextWorkspaceName,
  shortPath,
  spacesCount,
  spacesRows,
} from '../../lib/spaces/list'
import path from 'node:path'
import { TextAttributes } from '@opentui/core'
import type { TuiThemePalette } from '../theme'
import type { SpacesController, Workspace } from './spacesStore'
import { WorkspaceCards, cardColumns, cardsHeight, cardsWidth, type CardContents } from './WorkspaceCards'
import { cardStep } from '../../lib/spaces/cards'
import { SPACES_MANAGER_HINT, spaceLabels, workspaceCloseWarnings } from '../../lib/spaces/labels'
import { closeWorkspaceResources, subscribeWorkspaceResources, workspaceResources, workspaceResourceVersion } from './workspaceResources'
import { useSpacesState, useWorkspaceContext } from './workspaceContext'
import { MODAL_CONTENT_Z_INDEX, NAVIGATION_Z_INDEX } from './layers'
import type { ViewIconSet, ViewTabStyle } from '../viewSpec'
import { tuiIcon, tuiControlLabel } from './icons'
import { tabSegmentCaps } from './tabStrip'
import { useTuiPopupIconSet } from './iconContext'

type Key = { name: string; sequence: string; ctrl: boolean; shift: boolean }
const fit = (text: string, width: number) => (text.length > width ? text.slice(0, Math.max(0, width - 1)) + '…' : text)
export function workspaceBadge(controller: SpacesController, workspace: Workspace): string {
  const values = controller.runtime(workspace).snapshot()
  const attention = values.windowAttention instanceof Map ? [...values.windowAttention.values()] : []
  if (attention.some((mark) => mark?.error) || workspaceResources([workspace.id]).some((resource) => resource.error)) return '!'
  if (controller.getAttention(workspace.id)) return controller.getAttention(workspace.id)
  if (attention.some((mark) => mark?.unread)) return '●'
  return ''
}
/** Spaces the rail shows at once; the rest are a scroll away. */
const RAIL_SPACES = 5
function SpacesRailView({
  theme,
  width,
  onManage,
  iconSet = 'standard',
  under = false,
  expanded = false,
}: {
  theme: TuiThemePalette
  width: number
  onManage: (id?: string, close?: boolean) => void
  iconSet?: ViewIconSet
  under?: boolean
  /** The rail's Spaces section: every space, each followed by its workspaces. */
  expanded?: boolean
}) {
  const context = useWorkspaceContext()!
  useSyncExternalStore(context.controller.subscribeAttention, context.controller.getAttentionVersion, context.controller.getAttentionVersion)
  const state = useSpacesState(context)
  useSyncExternalStore(subscribeWorkspaceResources, workspaceResourceVersion, workspaceResourceVersion)
  // One space is the folder you are in: one row naming it, with the manage controls at its end.
  // The "Spaces" heading and a list return once there is a second space to choose between.
  if (state.spaces.length === 1 && !expanded) {
    const space = state.spaces[0]!
    const badge = space.workspaces.map((workspace) => workspaceBadge(context.controller, workspace)).find(Boolean)
    const label = space.name === path.basename(space.cwd) ? space.name : `${space.name} · ${path.basename(space.cwd)}`
    return (
      <box
        id="spaces-rail"
        zIndex={under ? 0 : NAVIGATION_Z_INDEX}
        height={1}
        flexShrink={0}
        flexDirection="row"
        paddingX={1}
        backgroundColor={theme.surface3}
        onMouseDown={(event) => {
          if (event.button === 0 || event.button === 2) {
            event.stopPropagation()
            onManage(event.button === 2 ? space.id : undefined)
          }
        }}
      >
        <text id={`space:${space.id}`} fg={theme.cyan} wrapMode="none">
          {fit(`${tuiIcon(iconSet, 'prompt', '▸')} ${label}`, Math.max(width - 12, 4))}
        </text>
        <box flexGrow={1} />
        <text fg={badgeColor(badge ?? '', theme)} wrapMode="none" selectable={false}>
          {badge ? `${badge} ` : ''}
        </text>
        <RailButton id="spaces-add" theme={theme} label={tuiControlLabel(iconSet, ' + ')} onPress={() => onManage(NEW_SPACE_ID)} />
        <RailButton id="spaces-menu" theme={theme} label={tuiControlLabel(iconSet, ' ⋯ ')} onPress={() => onManage()} />
      </box>
    )
  }
  // The heading in the rail's quiet grey (muted is orange in some palettes), and a rule under the list: it
  // separates where you are from the search and filters below it, as the filters' own rule does from the list.
  const quiet = sidebarQuietColor(theme)
  const faint = mixHexColor(quiet, theme.surface, 0.55) ?? theme.border
  const resting = mixHexColor(theme.text, theme.surface, 0.25) ?? theme.text
  const entries = spacesRows(state.spaces, '', !expanded)
  const activeIndex = Math.max(
    0,
    entries.findIndex(({ space, workspace }) => space.id === state.activeSpaceId && (!expanded || workspace?.id === space.activeWorkspaceId)),
  )
  const labels = spaceLabels(state.spaces)
  const rows = expanded ? entries.length : Math.min(RAIL_SPACES, entries.length)
  return (
    <box
      id="spaces-rail"
      zIndex={under ? 0 : NAVIGATION_Z_INDEX}
      height={rows + 2}
      flexShrink={expanded ? 1 : 0}
      flexDirection="column"
      overflow={expanded ? 'hidden' : 'visible'}
      border={[]}
      borderColor={theme.border}
    >
      <box height={1} paddingX={1} flexDirection="row">
        <text fg={quiet} attributes={TextAttributes.BOLD} flexShrink={0} wrapMode="none" selectable={false}>
          {entries.length > rows ? `SPACES ${state.spaces.length} ` : 'SPACES '}
        </text>
        {/* The heading's own rule sets the list apart from the Sessions/Coordinator tabs without spending a row. */}
        <box height={1} flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden">
          <text fg={faint} wrapMode="none" selectable={false}>
            {'─'.repeat(200)}
          </text>
        </box>
        <RailButton id="spaces-add" theme={theme} label={tuiControlLabel(iconSet, ' + ')} onPress={() => onManage(NEW_SPACE_ID)} />
        <RailButton id="spaces-menu" theme={theme} label={tuiControlLabel(iconSet, ' ⋯ ')} onPress={() => onManage()} />
      </box>
      <ScrollRows
        id="spaces-list"
        theme={theme}
        count={entries.length}
        index={activeIndex}
        room={rows}
        {...(expanded ? {} : { height: rows })}
        follow={state.activeSpaceId ?? ''}
        renderRow={(position, taken) => {
          const { space, workspace } = entries[position]!
          const current = space.id === state.activeSpaceId
          if (workspace) {
            const shownHere = current && space.activeWorkspaceId === workspace.id
            const mark = workspaceBadge(context.controller, workspace)
            return (
              <box
                key={workspace.id}
                id={`rail-workspace:${workspace.id}`}
                height={1}
                flexShrink={0}
                paddingX={1}
                flexDirection="row"
                backgroundColor={theme.surface}
                onMouseDown={(event) => {
                  if (event.button === 0) {
                    event.stopPropagation()
                    context.controller.activate(space.id, workspace.id)
                  } else if (event.button === 2) {
                    event.stopPropagation()
                    onManage(workspace.id)
                  }
                }}
              >
                <text
                  fg={shownHere ? theme.cyan : quiet}
                  wrapMode="none"
                  selectable={false}
                >{`     ${shownHere ? '● ' : '  '}${fit(workspace.name, Math.max(width - 14 - taken, 4))}`}</text>
                <box flexGrow={1} />
                <text fg={badgeColor(mark, theme)} wrapMode="none" selectable={false}>
                  {mark ? ` ${mark}` : ''}
                </text>
              </box>
            )
          }
          // Which space you are in is the band and the accent; what is happening in a space is a separate column on
          // the right, so an activity mark never takes the place of "current".
          const badge = space.workspaces.map((workspace) => workspaceBadge(context.controller, workspace)).find(Boolean) ?? ''
          // The name is what you read; what only tells two spaces apart (a number, a folder) stays quiet beside it.
          const label = fit(labels.get(space.id) ?? space.name, Math.max(width - 11 - taken, 4))
          const name = label.startsWith(space.name) ? space.name : label
          const detail = label.slice(name.length).replace(/^ (?:· )?/, '')
          return (
            <box
              key={space.id}
              id={`space:${space.id}`}
              height={1}
              flexShrink={0}
              paddingX={1}
              flexDirection="row"
              backgroundColor={current ? theme.surface3 : theme.surface}
              onMouseDown={(event) => {
                if (event.button === 0) {
                  event.stopPropagation()
                  context.controller.activate(space.id)
                } else if (event.button === 2) {
                  event.stopPropagation()
                  onManage(space.id)
                }
              }}
            >
              <text fg={theme.cyan} flexShrink={0} wrapMode="none" selectable={false}>
                {current ? ` ${tuiIcon(iconSet, 'prompt', '▸')} ` : '   '}
              </text>
              <SpanText fg={current ? theme.cyan : resting} attributes={current ? TextAttributes.BOLD : TextAttributes.NONE} wrapMode="none">
                {name}
                {detail ? <span fg={quiet} attributes={TextAttributes.NONE}>{`  ${detail}`}</span> : null}
              </SpanText>
              <box flexGrow={1} />
              <text fg={badgeColor(badge, theme)} wrapMode="none" selectable={false}>
                {badge ? ` ${badge}` : ''}
              </text>
            </box>
          )
        }}
      />
      <box id="spaces-rule" height={1} flexShrink={0} marginX={1} overflow="hidden">
        <text fg={faint} wrapMode="none" selectable={false}>
          {'─'.repeat(200)}
        </text>
      </box>
    </box>
  )
}
/** A text control lit under the pointer, like the sessions rail's `+ New`. */
function RailButton({ id, theme, label, onPress }: { id: string; theme: TuiThemePalette; label: string; onPress: () => void }) {
  const [hover, setHover] = useState(false)
  return (
    <box
      id={id}
      height={1}
      flexShrink={0}
      backgroundColor={hover ? theme.surface3 : undefined}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseDown={(event) => {
        if (event.button === 0) {
          event.stopPropagation()
          onPress()
        }
      }}
    >
      <text fg={hover ? theme.cyan : sidebarQuietColor(theme)} wrapMode="none" selectable={false}>
        {label}
      </text>
    </box>
  )
}

function badgeColor(badge: string, theme: TuiThemePalette): string {
  return badge === '!' ? theme.amber : badge === '●' ? theme.green : sidebarQuietColor(theme)
}

export { spaceLabels }

// `under` drops the bar beneath the layer while a full-screen popover covers the
// screen: above it, the bar painted over the popover's own top border.
function WorkspaceTabsView({
  theme,
  width,
  onManage,
  under = false,
  style,
  iconSet = 'standard',
}: {
  theme: TuiThemePalette
  width: number
  onManage: (id?: string, close?: boolean) => void
  under?: boolean
  style?: ViewTabStyle | 'standard'
  iconSet?: ViewIconSet
}) {
  const context = useWorkspaceContext()!
  useSyncExternalStore(context.controller.subscribeAttention, context.controller.getAttentionVersion, context.controller.getAttentionVersion)
  const state = useSpacesState(context)
  useSyncExternalStore(subscribeWorkspaceResources, workspaceResourceVersion, workspaceResourceVersion)
  const space = state.spaces.find((space) => space.id === state.activeSpaceId)!
  // Keep tabs at 12 columns, keeping the active workspace visible on narrow
  // terminals and reserving room for overflow and management controls.
  const active = Math.max(
    0,
    space.workspaces.findIndex((workspace) => workspace.id === space.activeWorkspaceId),
  )
  const caps = tabSegmentCaps(style)
  const gap = caps?.joined ? 0 : 1
  const fill = (index: number) =>
    index === active
      ? (mixHexColor(theme.cyan, theme.surface, 0.32) ?? theme.surface3)
      : caps?.joined && index % 2 !== 0
        ? theme.surface2
        : (mixHexColor(theme.cyan, theme.surface, 0.14) ?? theme.surface2)
  const storageWarning = context.controller.persistenceError || context.controller.recoveryWarning
  const budget = Math.max(6, width - 13 - (storageWarning ? 16 : 0))
  const tabs = space.workspaces.map((workspace) => {
    const badge = workspaceBadge(context.controller, workspace)
    const glyph = badge === '!' ? tuiIcon(iconSet, 'attention', badge) : badge === '●' ? tuiIcon(iconSet, 'updated', badge) : badge
    const label = `${glyph ? `${glyph} ` : ''}${workspace.name}`
    return { workspace, label, width: 12 }
  })
  let start = active
  let end = active + 1
  let used = tabs[active].width + gap
  while (start > 0 && used + tabs[start - 1].width + gap <= budget) used += tabs[--start].width + gap
  while (end < tabs.length && used + tabs[end].width + gap <= budget) used += tabs[end++].width + gap
  return (
    <box id="workspace-tabs" zIndex={under ? 0 : NAVIGATION_Z_INDEX} height={1} flexShrink={0} flexDirection="row" backgroundColor={theme.surface}>
      {start > 0 ? (
        <text fg={theme.dim} onMouseDown={() => onManage()}>
          ‹{' '}
        </text>
      ) : null}
      {tabs.slice(start, end).map(({ workspace, label, width: tabWidth }, offset) => {
        const selected = workspace.id === space.activeWorkspaceId
        const index = start + offset
        const background = caps ? fill(index) : selected ? theme.surface3 : theme.surface
        const title = fit(label, tabWidth - 6)
        return (
          <box
            key={workspace.id}
            id={`workspace-tab:${workspace.id}`}
            width={tabWidth}
            height={1}
            marginRight={gap}
            flexShrink={0}
            flexDirection="row"
            backgroundColor={background}
            onMouseDown={(event) => {
              event.stopPropagation()
              if (event.button === 0) context.controller.activate(space.id, workspace.id)
              else if (event.button === 2) onManage(workspace.id)
            }}
          >
            {caps ? (
              <text fg={background} bg={caps.joined && offset > 0 ? background : theme.surface}>
                {caps.joined && offset > 0 ? ' ' : caps.left}
              </text>
            ) : (
              <text fg={selected ? theme.cyan : theme.border}>[</text>
            )}
            {/* Center across the whole interior; the close control takes no layout space. */}
            <SpanText width={tabWidth - 2} textAlign="center" fg={caps ? theme.text : selected ? theme.cyan : theme.muted} wrapMode="none">
              {selected ? <b>{title}</b> : title}
            </SpanText>
            {caps ? (
              <text fg={background} bg={caps.joined && index + 1 < end ? fill(index + 1) : theme.surface}>
                {caps.right}
              </text>
            ) : (
              <text fg={selected ? theme.cyan : theme.border}>]</text>
            )}
            <box
              id={`workspace-close:${workspace.id}`}
              position="absolute"
              right={1}
              top={0}
              width={2}
              height={1}
              onMouseDown={(event) => {
                if (event.button === 0) {
                  event.stopPropagation()
                  onManage(workspace.id, true)
                }
              }}
            >
              <text fg={theme.dim}>{` ${tuiIcon(iconSet, 'error', '×')}`}</text>
            </box>
          </box>
        )
      })}
      {end < tabs.length ? (
        <text fg={theme.dim} onMouseDown={() => onManage()}>
          ›{' '}
        </text>
      ) : null}
      <box
        id="workspace-add"
        width={3}
        height={1}
        flexShrink={0}
        onMouseDown={(event) => {
          if (event.button === 0) {
            event.stopPropagation()
            context.controller.addWorkspace(space.id)
          }
        }}
      >
        <text fg={theme.cyan}>{tuiControlLabel(iconSet, ' + ')}</text>
      </box>
      {storageWarning ? (
        <text fg={theme.red} onMouseDown={() => onManage()}>
          {' '}
          ! restore/save{' '}
        </text>
      ) : null}
      <box
        id="workspace-menu"
        width={6}
        height={1}
        flexShrink={0}
        onMouseDown={(event) => {
          if (event.button === 0) {
            event.stopPropagation()
            onManage()
          }
        }}
      >
        <text fg={theme.muted}>{iconSet === 'standard' ? 'menu' : `${tuiIcon(iconSet, 'commands', '')} menu`}</text>
      </box>
    </box>
  )
}
export function WorkspaceLauncher({
  theme,
  cwd,
  onOpenSession,
  onNewAgent,
  onTerminal,
  onLayout,
}: {
  theme: TuiThemePalette
  cwd: string
  onOpenSession: () => void
  onNewAgent: () => void
  onTerminal: () => void
  onLayout: () => void
}) {
  const context = useWorkspaceContext()
  const quiet = sidebarQuietColor(theme)
  const options = [
    ['open-session', 1, 'Open session', 'Pick one from the sidebar', onOpenSession],
    ['start-agent', 2, 'Start agent', 'A new session in this folder', onNewAgent],
    ['open-terminal', 3, 'Open terminal', 'A shell in this folder', onTerminal],
    ['apply-layout', 4, 'Apply saved layout', 'Bring back a set of windows', onLayout],
  ] as const
  return (
    <box id="workspace-launcher" flexGrow={1} flexDirection="column" padding={2}>
      <text fg={theme.cyan} attributes={TextAttributes.BOLD} wrapMode="none">
        {context ? `Workspace ${context.runtime.workspace.name} · ${context.space.name}` : 'New workspace'}
      </text>
      <text fg={quiet} wrapMode="word">
        {shortPath(cwd)}
      </text>
      <box height={1} flexShrink={0} />
      {options.map(([id, digit, label, detail, action]) => (
        <LauncherRow key={id} id={`workspace-launcher:${id}`} theme={theme} digit={digit} label={label} detail={detail} onPress={action} />
      ))}
    </box>
  )
}
function LauncherRow({
  id,
  theme,
  digit,
  label,
  detail,
  onPress,
}: {
  id: string
  theme: TuiThemePalette
  digit: number
  label: string
  detail: string
  onPress: () => void
}) {
  const [hover, setHover] = useState(false)
  return (
    <box
      id={id}
      height={1}
      maxWidth={64}
      marginBottom={1}
      flexShrink={0}
      flexDirection="row"
      overflow="hidden"
      backgroundColor={hover ? theme.surface3 : undefined}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseDown={(event) => {
        if (event.button === 0) {
          event.stopPropagation()
          onPress()
        }
      }}
    >
      <text fg={theme.cyan} flexShrink={0} wrapMode="none" selectable={false}>{`[${digit}] `}</text>
      <text fg={theme.text} flexShrink={0} wrapMode="none" selectable={false}>
        {label.padEnd(22)}
      </text>
      <text fg={sidebarQuietColor(theme)} wrapMode="none" selectable={false}>
        {detail}
      </text>
    </box>
  )
}
export { NEW_SPACE_ID }

type Edit = { kind: 'space' | 'workspace' | 'rename'; id?: string; text: string }
/** What a workspace has open, a tab at a time. */
const workspaceContents = (controller: SpacesController, workspace: Workspace): OverviewWindow[] =>
  workspaceWindowOverview(controller.runtime(workspace)).flatMap((window) => (window.tabs?.length ? window.tabs : [window]))
const titlesOf = (contents: CardContents, workspace: { id: string }) => (contents.get(workspace.id) ?? []).map((window) => window.title).join(', ')

export function SpacesManager({
  controller,
  theme,
  width,
  height,
  initialId: requestedId,
  closeId,
  quickSwitch,
  loadProjects,
  onClose,
  onKeyHandlerReady,
  initialFolder,
  onBrowseFolder,
}: {
  controller: SpacesController
  theme: TuiThemePalette
  width: number
  height: number
  initialId?: string
  closeId?: string
  onClose: () => void
  quickSwitch?: boolean
  /** Folders your sessions ran in, offered for a new space. */
  loadProjects?: () => Promise<string[]>
  onKeyHandlerReady: (handler: (key: Key) => boolean) => void
  /** The folder a browse came back with: "New space" opens filled in with it. */
  initialFolder?: string
  /** Tab on "New space" (or a click on its hint): pick the folder in the Files browser, as a new session does. */
  onBrowseFolder?: (from: string) => void
}) {
  const headingIcon = tuiIcon(useTuiPopupIconSet(), 'layout', '')
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  useSyncExternalStore(controller.subscribeAttention, controller.getAttentionVersion, controller.getAttentionVersion)
  const startAdding = requestedId === NEW_SPACE_ID
  const addingTo = newWorkspaceSpace(requestedId)
  const initialId = startAdding || addingTo ? undefined : requestedId
  const [switchOnly, setSwitchOnly] = useState(Boolean(quickSwitch && state.spaces.length && !startAdding && !addingTo && !closeId))
  const [query, setQuery] = useState('')
  const contents = useMemo(
    () =>
      new Map(
        switchOnly
          ? []
          : state.spaces.flatMap((space) => space.workspaces.map((workspace) => [workspace.id, workspaceContents(controller, workspace)] as const)),
      ),
    [state.spaces, switchOnly],
  )
  const filtered = useMemo(
    () => spacesRows(state.spaces, query, switchOnly, (workspace) => titlesOf(contents, workspace)),
    [state.spaces, query, switchOnly, contents],
  )
  const labels = useMemo(() => spaceLabels(state.spaces), [state.spaces])
  const activeSpace = controller.activeSpace()
  const activeWorkspaceId = controller.activeWorkspace()?.id
  const [heldId, setHeldId] = useState<string | null>(initialId ?? (switchOnly ? activeSpace?.id : activeWorkspaceId) ?? null)
  const [cursor, setCursor] = useState(0)
  const [edit, setEditing] = useState<Edit | null>(
    addingTo
      ? { kind: 'workspace', id: addingTo, text: '' }
      : state.spaces.length && !startAdding
        ? null
        : { kind: 'space', text: initialFolder ?? (state.spaces.length ? '' : controller.launchCwd) },
  )
  const [choice, setChoice] = useState(-1)
  const [confirm, setConfirm] = useState<{ id: string; lines: string[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const setEdit = (next: Edit | null) => {
    setEditing(next)
    setChoice(-1)
    setError(null)
  }
  // The folders inside a typed path are read off this thread's back; an answer for older text is dropped.
  const typedFolder = edit?.kind === 'space' ? edit.text : ''
  const [listing, setListing] = useState<{ text: string; exists: boolean; folders: string[] } | null>(null)
  useEffect(() => {
    if (!looksLikePath(typedFolder)) return
    let current = true
    void completeFolder(typedFolder, controller.launchCwd).then((found) => {
      if (current) setListing({ text: typedFolder, ...found })
    })
    return () => {
      current = false
    }
  }, [typedFolder])
  const addingSpace = edit?.kind === 'space'
  const [projects, setProjects] = useState<readonly string[]>([])
  useEffect(() => {
    if (!addingSpace || !loadProjects) return
    let current = true
    void loadProjects().then(
      (found) => {
        if (current) setProjects(found)
      },
      () => {},
    ) // the path can still be typed
    return () => {
      current = false
    }
  }, [addingSpace])
  const choices = useMemo(
    () => (edit?.kind === 'space' ? folderChoices(typedFolder, projects, listing?.folders ?? [], state.spaces) : []),
    [edit?.kind, typedFolder, projects, listing, state.spaces],
  )
  // A project's name picks the first project found; a path means itself until a folder in it is chosen.
  const picked = Math.min(choice < 0 && !looksLikePath(typedFolder) && typedFolder.trim() ? 0 : choice, choices.length - 1)
  const folder = picked >= 0 ? choices[picked]!.path : looksLikePath(typedFolder) ? typedFolder : ''
  const heldIndex = heldId ? filtered.findIndex((row) => row.id === heldId) : -1
  const index = heldIndex >= 0 ? heldIndex : Math.min(cursor, Math.max(0, filtered.length - 1))
  const selected = filtered[index]
  const manageSpaces = useCallback(() => {
    setSwitchOnly(false)
    setQuery('')
    setCursor(0)
    setHeldId(controller.activeWorkspace()?.id ?? null)
  }, [controller])
  const closeItem = (id: string) => {
    const workspaces = controller.workspacesFor(id)
    for (const workspace of workspaces) closeWorkspaceResources(workspace.id)
    controller.close(id)
    setConfirm(null)
    if (!controller.activeSpace()) setEdit({ kind: 'space', text: controller.launchCwd })
  }
  const requestClose = (id: string) => {
    const workspaces = controller.workspacesFor(id)
    for (const workspace of workspaces) controller.runtime(workspace).flushers.forEach((flush) => flush())
    const lines = workspaceResources(workspaces.map((workspace) => workspace.id))
      .filter((resource) => resource.running)
      .map((resource) => `Stop terminal/process: ${resource.label}`)
    for (const workspace of workspaces) lines.push(...workspaceCloseWarnings(workspace.name, controller.runtime(workspace).snapshot()))
    if (lines.length) setConfirm({ id, lines })
    else closeItem(id)
  }
  useEffect(() => {
    if (closeId) requestClose(closeId)
  }, [])
  const submit = () => {
    if (!edit) return
    try {
      if (edit.kind === 'rename' && edit.id) controller.rename(edit.id, edit.text)
      else if (edit.kind === 'workspace' && edit.id) controller.addWorkspace(edit.id, edit.text)
      else {
        if (!folder) throw new Error('Choose an existing project directory')
        const cwd = expandFolder(folder, controller.launchCwd)
        if (!existsSync(cwd) || !statSync(cwd).isDirectory()) throw new Error('Choose an existing project directory')
        controller.addSpace(cwd)
      }
      setEdit(null)
      onClose()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to update spaces')
    }
  }
  const newSpace = () => setEdit({ kind: 'space', text: '' })
  const newWorkspace = (spaceId = selected?.space.id ?? activeSpace?.id) => {
    if (spaceId) setEdit({ kind: 'workspace', id: spaceId, text: '' })
  }
  // Cards where there is room for them; a small terminal, and the switcher, get one line each.
  const cards = !switchOnly && width >= 48 && height >= 18
  const columns = cards ? cardColumns(filtered, Math.min(width, 142) - 6) : 1
  const select = (position: number) => {
    setHeldId(null)
    setCursor(Math.max(0, Math.min(filtered.length - 1, position)))
  }
  const handle = useCallback(
    (key: Key): boolean => {
      if (edit) {
        if (key.name === 'escape') {
          if (state.spaces.length && !startAdding && !addingTo) setEdit(null)
          else onClose()
          return true
        }
        if (key.name === 'return') {
          submit()
          return true
        }
        if (edit.kind !== 'space') return false
        if (key.name === 'tab' && onBrowseFolder) {
          onBrowseFolder(folder || edit.text)
          return true
        }
        if (key.name === 'down' || key.name === 'up') {
          setChoice(Math.max(-1, Math.min(choices.length - 1, picked + (key.name === 'down' ? 1 : -1))))
          return true
        }
        // Into the folder, to see what is inside it.
        if (key.ctrl && key.name === 'right' && picked >= 0) {
          setEdit({ ...edit, text: `${choices[picked]!.path}/` })
          return true
        }
        return false
      }
      if (confirm) {
        if (key.name === 'y' || key.name === 'return') closeItem(confirm.id)
        else if (key.name === 'escape' || key.name === 'n') setConfirm(null)
        return true
      }
      if (key.name === 'escape') {
        onClose()
        return true
      }
      if (key.name === 'down' || key.name === 'up') {
        select(cards ? cardStep(filtered, columns, index, key.name) : index + (key.name === 'down' ? 1 : -1))
        return true
      }
      // With a search typed they move its cursor.
      if (cards && !key.ctrl && !query && (key.name === 'left' || key.name === 'right')) {
        select(cardStep(filtered, columns, index, key.name))
        return true
      }
      if (key.name === 'pagedown' || key.name === 'pageup') {
        select(index + (key.name === 'pagedown' ? 1 : -1) * (cards ? columns * 3 : 10))
        return true
      }
      if (key.name === 'return' && selected) {
        controller.activate(selected.space.id, selected.workspace?.id)
        onClose()
        return true
      }
      if (switchOnly) {
        if (key.ctrl && key.name === 'g') {
          manageSpaces()
          return true
        }
        return false
      }
      if (key.ctrl && key.name === 'n') {
        newWorkspace()
        return true
      }
      if (key.ctrl && key.name === 'a') {
        newSpace()
        return true
      }
      if (key.ctrl && key.name === 'r' && selected) {
        setEdit({ kind: 'rename', id: selected.id, text: selected.workspace?.name ?? selected.space.name })
        return true
      }
      if (key.ctrl && key.name === 'x' && selected) {
        requestClose(selected.id)
        return true
      }
      if (key.ctrl && (key.name === 'left' || key.name === 'right') && selected) {
        setHeldId(selected.id)
        controller.move(selected.id, key.name === 'left' ? -1 : 1)
        return true
      }
      return false
    },
    [
      edit,
      confirm,
      selected,
      index,
      filtered.length,
      state,
      controller,
      onClose,
      onBrowseFolder,
      switchOnly,
      manageSpaces,
      choices,
      picked,
      folder,
      cards,
      columns,
      query,
    ],
  )
  useEffect(() => {
    onKeyHandlerReady(handle)
  }, [handle, onKeyHandlerReady])
  const prompt = Boolean(edit && edit.kind !== 'space')
  const popWidth = Math.max(24, Math.min(width - 2, prompt ? 64 : switchOnly ? 68 : cards && !edit && !confirm ? cardsWidth(columns, width - 6) + 4 : 104))
  const wanted = prompt ? 6 : edit || confirm ? 26 : switchOnly ? filtered.length + 8 : cards ? Math.max(8, cardsHeight(filtered, columns, contents)) + 8 : 34
  const popHeight = Math.max(prompt ? 6 : 10, Math.min(height - 2, wanted))
  const inner = popWidth - 4
  const wide = inner >= 56
  // One column for names and one for what is beside them, so both can be read down the list.
  const nameWidth = Math.max(8, Math.floor(inner * 0.38))
  const editSpace = edit?.kind === 'workspace' ? state.spaces.find((space) => space.id === edit.id) : undefined
  const heading = confirm
    ? 'Close workspace / space'
    : edit?.kind === 'space'
      ? 'New space · project directory'
      : edit?.kind === 'workspace'
        ? `New workspace in ${editSpace?.name ?? 'this space'}`
        : edit
          ? 'Rename'
          : switchOnly
            ? 'Switch Space'
            : 'Spaces and workspaces'
  const row = (position: number, taken: number) => {
    const { id, space, workspace } = filtered[position]!
    const here = workspace ? workspace.id === activeWorkspaceId : space.id === activeSpace?.id
    const badge = workspace ? workspaceBadge(controller, workspace) : ''
    const noteWidth = inner - nameWidth - 3 - taken
    const note = workspace ? titlesOf(contents, workspace) || 'empty' : fitPath(space.cwd, noteWidth)
    const mark = switchOnly ? (here ? '✓ ' : '  ') : workspace ? (here ? '  ▸ ' : '    ') : ''
    const name = fitText(`${mark}${workspace ? workspace.name : switchOnly ? (labels.get(space.id) ?? space.name) : space.name}`, nameWidth)
    return (
      <box
        key={id}
        id={`spaces-manager:row:${id}`}
        height={1}
        flexShrink={0}
        flexDirection="row"
        backgroundColor={position === index ? theme.surface3 : theme.surface}
        onMouseDown={(event) => {
          if (event.button === 0) {
            event.stopPropagation()
            controller.activate(space.id, workspace?.id)
            onClose()
          }
        }}
      >
        <text
          fg={here || !workspace ? theme.cyan : theme.text}
          attributes={workspace ? TextAttributes.NONE : TextAttributes.BOLD}
          wrapMode="none"
          selectable={false}
        >
          {name}
        </text>
        <text fg={badgeColor(badge, theme)} wrapMode="none" selectable={false}>{` ${badge || ' '} `}</text>
        <text fg={workspace && contents.get(workspace.id)?.length ? theme.muted : sidebarQuietColor(theme)} wrapMode="none" selectable={false}>
          {fitText(note, noteWidth)}
        </text>
      </box>
    )
  }
  const folderRow = (position: number, taken: number) => {
    const { path: folderPath, note } = choices[position]!
    const on = position === picked
    return (
      <box
        key={folderPath}
        id={`spaces-manager:folder:${position}`}
        height={1}
        flexShrink={0}
        flexDirection="row"
        backgroundColor={on ? theme.surface3 : theme.surface}
        onMouseDown={(event) => {
          if (event.button === 0) {
            event.stopPropagation()
            if (on) submit()
            else setChoice(position)
          }
        }}
      >
        <text fg={on ? theme.cyan : theme.text} wrapMode="none" selectable={false}>
          {fitText(`${on ? '› ' : '  '}${path.basename(folderPath)}`, nameWidth)}
        </text>
        <text
          fg={sidebarQuietColor(theme)}
          wrapMode="none"
          selectable={false}
        >{` ${fitText(fitPath(folderPath, inner - nameWidth - 13 - taken), inner - nameWidth - 13 - taken)}${note.padStart(12)}`}</text>
      </box>
    )
  }
  // What Enter will do, said before it is pressed.
  const outcome = !folder
    ? 'Type a project’s name, or a path such as ~/Documents'
    : picked < 0 && listing?.text === typedFolder && !listing.exists
      ? 'No such folder yet: pick one below or keep typing'
      : `Enter makes “${path.basename(expandFolder(folder, controller.launchCwd))}” in ${shortPath(expandFolder(folder, controller.launchCwd))}`
  return (
    <box
      id="spaces-manager"
      position="absolute"
      left={Math.max(0, Math.floor((width - popWidth) / 2))}
      top={Math.max(0, Math.floor((height - popHeight) / 2))}
      width={popWidth}
      height={popHeight}
      border
      borderStyle="rounded"
      borderColor={theme.cyan}
      backgroundColor={theme.surface}
      zIndex={MODAL_CONTENT_Z_INDEX}
      paddingX={1}
      flexDirection="column"
    >
      <box height={1} flexShrink={0} flexDirection="row">
        <text fg={theme.cyan} wrapMode="none">
          {headingIcon ? `${headingIcon} ` : ''}
          {heading}
        </text>
        {!edit && !confirm && !switchOnly && wide ? (
          <>
            <text fg={sidebarQuietColor(theme)} wrapMode="none">
              {inner >= 80 ? `   ${spacesCount(state.spaces)}` : ''}
            </text>
            <box flexGrow={1} />
            <RailButton id="spaces-manager:new-space" theme={theme} label="+ New space" onPress={newSpace} />
          </>
        ) : null}
      </box>
      {edit ? (
        <>
          <input
            id="spaces-manager:edit"
            focused
            value={edit.text}
            onInput={(text) => setEdit({ ...edit, text })}
            placeholder={
              edit.kind === 'workspace'
                ? `Name · leave empty for ${editSpace ? nextWorkspaceName(editSpace) : 'a number'}`
                : edit.kind === 'space'
                  ? 'Project or folder…'
                  : 'Name'
            }
          />
          {edit.kind === 'space' ? (
            <>
              <text id="spaces-manager:outcome" height={1} flexShrink={0} fg={folder ? theme.muted : sidebarQuietColor(theme)} wrapMode="none">
                {fitText(outcome, inner)}
              </text>
              {choices.length ? (
                <ScrollRows
                  id="spaces-manager:folders"
                  theme={theme}
                  count={choices.length}
                  index={Math.max(0, picked)}
                  room={popHeight - 9}
                  follow={typedFolder}
                  renderRow={folderRow}
                />
              ) : (
                <text flexGrow={1} fg={theme.dim}>
                  {looksLikePath(typedFolder) ? 'No folders inside' : typedFolder.trim() ? 'No project by that name' : ''}
                </text>
              )}
            </>
          ) : (
            <box flexGrow={1} />
          )}
        </>
      ) : confirm ? (
        <scrollbox flexGrow={1} scrollY>
          {confirm.lines.map((line, index) => (
            <text key={index} fg={theme.amber} wrapMode="word">
              {line}
            </text>
          ))}
          <text fg={theme.dim}>Agent sessions will continue running.</text>
        </scrollbox>
      ) : (
        <>
          <input
            id="spaces-manager:search"
            focused
            value={query}
            onInput={(text) => {
              setQuery(text)
              setHeldId(null)
              setCursor(
                firstMatch(
                  spacesRows(state.spaces, text, switchOnly, (workspace) => titlesOf(contents, workspace)),
                  text,
                ),
              )
            }}
            placeholder={switchOnly ? 'Search Spaces…' : 'Search spaces, workspaces or what is open in them…'}
          />
          {filtered.length && cards ? (
            <>
              <box height={1} flexShrink={0} />
              <WorkspaceCards
                id="spaces-manager:list"
                theme={theme}
                rows={filtered}
                columns={columns}
                width={inner}
                index={index}
                contents={contents}
                labels={labels}
                activeSpaceId={activeSpace?.id}
                activeWorkspaceId={activeWorkspaceId}
                badgeOf={(workspace) => {
                  const mark = workspaceBadge(controller, workspace)
                  return { mark, color: badgeColor(mark, theme) }
                }}
                onPick={(row) => {
                  controller.activate(row.space.id, row.workspace?.id)
                  onClose()
                }}
                onNew={newWorkspace}
              />
            </>
          ) : filtered.length ? (
            <ScrollRows id="spaces-manager:list" theme={theme} count={filtered.length} index={index} room={popHeight - 6} follow={query} renderRow={row} />
          ) : (
            <text flexGrow={1} fg={theme.dim}>
              {switchOnly ? 'No matching Spaces' : 'No matching spaces or workspaces'}
            </text>
          )}
        </>
      )}
      {error || controller.persistenceError || controller.recoveryWarning ? (
        <text fg={theme.red} wrapMode="word">
          {error ?? controller.persistenceError ?? controller.recoveryWarning}
        </text>
      ) : null}
      {edit?.kind === 'space' && onBrowseFolder ? (
        <box
          id="spaces-manager:browse"
          height={1}
          flexShrink={0}
          flexDirection="row"
          onMouseDown={(event) => {
            if (event.button === 0) {
              event.stopPropagation()
              onBrowseFolder(folder || edit.text)
            }
          }}
        >
          <text fg={theme.cyan} wrapMode="none" selectable={false}>
            → Browse folders…
          </text>
        </box>
      ) : null}
      {switchOnly ? (
        <box
          id="spaces-manager:manage"
          height={1}
          flexShrink={0}
          onMouseDown={(event) => {
            if (event.button === 0) {
              event.stopPropagation()
              manageSpaces()
            }
          }}
        >
          <text fg={theme.cyan}>Ctrl+G Manage Spaces</text>
        </box>
      ) : null}
      <KeyHints
        theme={theme}
        {...(popHeight < 16 && !edit && !confirm ? { width: inner } : { wrap: true })}
        hint={
          confirm
            ? 'Enter/y close · Escape/n cancel'
            : edit?.kind === 'space'
              ? `↑↓ choose · Ctrl+→ look inside · Enter create${onBrowseFolder ? ' · Tab browse folders' : ''} · Escape cancel`
              : edit
                ? `Enter ${edit.kind === 'workspace' ? 'create' : 'save'} · Escape cancel`
                : switchOnly
                  ? '↑↓ select · Enter switch · Esc close'
                  : SPACES_MANAGER_HINT
        }
      />
    </box>
  )
}
export const WorkspaceTabs = steady(WorkspaceTabsView, ['onManage'])
export const SpacesRail = steady(SpacesRailView, ['onManage'])
