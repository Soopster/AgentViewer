/** @jsxImportSource @opentui/react */
import { SpanText } from './SpanText'
import { steady } from '../../lib/plugins/steady'
import { KeyHints } from './mouseKeys'
import { sidebarQuietColor } from './app/SidebarChrome'
import { mixHexColor } from './app/transcriptStyle'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { TextAttributes } from '@opentui/core'
import type { TuiThemePalette } from '../theme'
import type { SpacesController, Workspace } from './spacesStore'
import { SPACES_MANAGER_HINT, spaceLabels, workspaceCloseWarnings } from '../../lib/spaces/labels'
import { closeWorkspaceResources, subscribeWorkspaceResources, workspaceResources, workspaceResourceVersion } from './workspaceResources'
import { useWorkspaceContext } from './workspaceContext'
import { MODAL_CONTENT_Z_INDEX, NAVIGATION_Z_INDEX } from './layers'
import type { ViewIconSet, ViewTabStyle } from '../viewSpec'
import { tuiIcon, tuiControlLabel } from './icons'
import { tabSegmentCaps } from './tabStrip'
import { useTuiPopupIconSet } from './iconContext'

type Key = { name: string; sequence: string; ctrl: boolean; shift: boolean }
const fit = (text: string, width: number) => text.length > width ? text.slice(0, Math.max(0, width - 1)) + '…' : text
export function workspaceBadge(controller: SpacesController, workspace: Workspace): string {
  const values = controller.runtime(workspace).snapshot()
  const attention = values.windowAttention instanceof Map ? [...values.windowAttention.values()] : []
  if (attention.some(mark => mark?.error) || workspaceResources([workspace.id]).some(resource => resource.error)) return '!'
  if (controller.getAttention(workspace.id)) return controller.getAttention(workspace.id)
  if (attention.some(mark => mark?.unread)) return '●'
  return ''
}
function SpacesRailView({ theme, width, onManage, iconSet = 'standard', under = false, expanded = false }: { theme: TuiThemePalette; width: number; onManage: (id?: string, close?: boolean) => void; iconSet?: ViewIconSet; under?: boolean
  /** The rail's Spaces section: every space, each followed by its workspaces. */
  expanded?: boolean
}) {
  const context = useWorkspaceContext()!
  useSyncExternalStore(context.controller.subscribeAttention, context.controller.getAttentionVersion, context.controller.getAttentionVersion)
  const state = useSyncExternalStore(context.controller.subscribe, context.controller.getSnapshot, context.controller.getSnapshot)
  useSyncExternalStore(subscribeWorkspaceResources, workspaceResourceVersion, workspaceResourceVersion)
  const spaceCount = Math.min(4, state.spaces.length)
  // One space is the folder you are in: one row naming it, with the manage controls at its end.
  // The "Spaces" heading and a list return once there is a second space to choose between.
  if (state.spaces.length === 1 && !expanded) {
    const space = state.spaces[0]!
    const badge = space.workspaces.map(workspace => workspaceBadge(context.controller, workspace)).find(Boolean)
    const label = space.name === path.basename(space.cwd) ? space.name : `${space.name} · ${path.basename(space.cwd)}`
    return <box id="spaces-rail" zIndex={under ? 0 : NAVIGATION_Z_INDEX} height={1} flexShrink={0} flexDirection="row" paddingX={1} backgroundColor={theme.surface3}
      onMouseDown={event => { if (event.button === 0 || event.button === 2) { event.stopPropagation(); onManage(event.button === 2 ? space.id : undefined) } }}>
      <text id={`space:${space.id}`} fg={theme.cyan} wrapMode="none">{fit(`${tuiIcon(iconSet, 'prompt', '▸')} ${label}`, Math.max(width - 12, 4))}</text>
      <box flexGrow={1} />
      <text fg={badgeColor(badge ?? '', theme)} wrapMode="none" selectable={false}>{badge ? `${badge} ` : ''}</text>
      <RailButton id="spaces-add" theme={theme} label={tuiControlLabel(iconSet, ' + ')} onPress={() => onManage(NEW_SPACE_ID)} />
      <RailButton id="spaces-menu" theme={theme} label={tuiControlLabel(iconSet, ' ⋯ ')} onPress={() => onManage()} />
    </box>
  }
  // The heading in the rail's quiet grey (muted is orange in some palettes), and a rule under the list: it
  // separates where you are from the search and filters below it, as the filters' own rule does from the list.
  const quiet = sidebarQuietColor(theme)
  const faint = mixHexColor(quiet, theme.surface, 0.55) ?? theme.border
  const resting = mixHexColor(theme.text, theme.surface, 0.25) ?? theme.text
  const activeIndex = state.spaces.findIndex(space => space.id === state.activeSpaceId)
  const shown = expanded ? state.spaces : state.spaces.slice(Math.max(0, activeIndex - 3), Math.max(4, activeIndex + 1))
  const labels = spaceLabels(state.spaces)
  const rows = expanded ? shown.reduce((total, space) => total + 1 + space.workspaces.length, 0) : spaceCount
  return <box id="spaces-rail" zIndex={under ? 0 : NAVIGATION_Z_INDEX} height={rows + 2} flexShrink={expanded ? 1 : 0} flexDirection="column" overflow={expanded ? 'hidden' : 'visible'} border={[]} borderColor={theme.border}>
    <box height={1} paddingX={1} flexDirection="row">
      <text fg={quiet} attributes={TextAttributes.BOLD} flexShrink={0} wrapMode="none" selectable={false}>SPACES </text>
      {/* The heading's own rule sets the list apart from the Sessions/Coordinator tabs without spending a row. */}
      <box height={1} flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden">
        <text fg={faint} wrapMode="none" selectable={false}>{'─'.repeat(200)}</text>
      </box>
      <RailButton id="spaces-add" theme={theme} label={tuiControlLabel(iconSet, ' + ')} onPress={() => onManage(NEW_SPACE_ID)} />
      <RailButton id="spaces-menu" theme={theme} label={tuiControlLabel(iconSet, ' ⋯ ')} onPress={() => onManage()} />
    </box>
    {shown.map(space => {
      // Which space you are in is the band and the accent; what is happening in a space is a separate column on
      // the right, so an activity mark never takes the place of "current".
      const current = space.id === state.activeSpaceId
      const badge = space.workspaces.map(workspace => workspaceBadge(context.controller, workspace)).find(Boolean) ?? ''
      // The name is what you read; what only tells two spaces apart (a number, a folder) stays quiet beside it.
      const label = fit(labels.get(space.id) ?? space.name, Math.max(width - 11, 4))
      const name = label.startsWith(space.name) ? space.name : label
      const detail = label.slice(name.length).replace(/^ (?:· )?/, '')
      const row = <box key={space.id} id={`space:${space.id}`} height={1} flexShrink={0} paddingX={1} flexDirection="row" backgroundColor={current ? theme.surface3 : theme.surface}
        onMouseDown={event => { if (event.button === 0) { event.stopPropagation(); context.controller.activate(space.id) } else if (event.button === 2) { event.stopPropagation(); onManage(space.id) } }}>
        <text fg={theme.cyan} flexShrink={0} wrapMode="none" selectable={false}>{current ? ` ${tuiIcon(iconSet, 'prompt', '▸')} ` : '   '}</text>
        <SpanText fg={current ? theme.cyan : resting} attributes={current ? TextAttributes.BOLD : TextAttributes.NONE} wrapMode="none">{name}{detail ? <span fg={quiet} attributes={TextAttributes.NONE}>{`  ${detail}`}</span> : null}</SpanText>
        <box flexGrow={1} />
        <text fg={badgeColor(badge, theme)} wrapMode="none" selectable={false}>{badge ? ` ${badge}` : ''}</text>
      </box>
      if (!expanded) return row
      return [row, ...space.workspaces.map(workspace => {
        const shownHere = current && space.activeWorkspaceId === workspace.id
        const mark = workspaceBadge(context.controller, workspace)
        return <box key={workspace.id} id={`rail-workspace:${workspace.id}`} height={1} flexShrink={0} paddingX={1} flexDirection="row" backgroundColor={theme.surface}
          onMouseDown={event => { if (event.button === 0) { event.stopPropagation(); context.controller.activate(space.id, workspace.id) } else if (event.button === 2) { event.stopPropagation(); onManage(workspace.id) } }}>
          <text fg={shownHere ? theme.cyan : quiet} wrapMode="none" selectable={false}>{`     ${shownHere ? '● ' : '  '}${fit(workspace.name, Math.max(width - 14, 4))}`}</text>
          <box flexGrow={1} />
          <text fg={badgeColor(mark, theme)} wrapMode="none" selectable={false}>{mark ? ` ${mark}` : ''}</text>
        </box>
      })]
    })}
    <box id="spaces-rule" height={1} flexShrink={0} marginX={1} overflow="hidden">
      <text fg={faint} wrapMode="none" selectable={false}>{'─'.repeat(200)}</text>
    </box>
  </box>
}
/** A text control lit under the pointer, like the sessions rail's `+ New`. */
function RailButton({ id, theme, label, onPress }: { id: string; theme: TuiThemePalette; label: string; onPress: () => void }) {
  const [hover, setHover] = useState(false)
  return <box id={id} height={1} flexShrink={0} backgroundColor={hover ? theme.surface3 : undefined}
    onMouseOver={() => setHover(true)} onMouseOut={() => setHover(false)}
    onMouseDown={event => { if (event.button === 0) { event.stopPropagation(); onPress() } }}>
    <text fg={hover ? theme.cyan : sidebarQuietColor(theme)} wrapMode="none" selectable={false}>{label}</text>
  </box>
}

function badgeColor(badge: string, theme: TuiThemePalette): string {
  return badge === '!' ? theme.amber : badge === '●' ? theme.green : sidebarQuietColor(theme)
}

export { spaceLabels }

// `under` drops the bar beneath the layer while a full-screen popover covers the
// screen: above it, the bar painted over the popover's own top border.
function WorkspaceTabsView({ theme, width, onManage, under = false, style, iconSet = 'standard' }: {
  theme: TuiThemePalette; width: number; onManage: (id?: string, close?: boolean) => void
  under?: boolean; style?: ViewTabStyle | 'standard'; iconSet?: ViewIconSet
}) {
  const context = useWorkspaceContext()!
  useSyncExternalStore(context.controller.subscribeAttention, context.controller.getAttentionVersion, context.controller.getAttentionVersion)
  const state = useSyncExternalStore(context.controller.subscribe, context.controller.getSnapshot, context.controller.getSnapshot)
  useSyncExternalStore(subscribeWorkspaceResources, workspaceResourceVersion, workspaceResourceVersion)
  const space = state.spaces.find(space => space.id === state.activeSpaceId)!
  // Keep tabs at 12 columns, keeping the active workspace visible on narrow
  // terminals and reserving room for overflow and management controls.
  const active = Math.max(0, space.workspaces.findIndex(workspace => workspace.id === space.activeWorkspaceId))
  const caps = tabSegmentCaps(style)
  const gap = caps?.joined ? 0 : 1
  const fill = (index: number) => index === active ? mixHexColor(theme.cyan, theme.surface, 0.32) ?? theme.surface3
    : caps?.joined && index % 2 !== 0 ? theme.surface2 : mixHexColor(theme.cyan, theme.surface, 0.14) ?? theme.surface2
  const storageWarning = context.controller.persistenceError || context.controller.recoveryWarning
  const budget = Math.max(6, width - 13 - (storageWarning ? 16 : 0))
  const tabs = space.workspaces.map(workspace => {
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
  return <box id="workspace-tabs" zIndex={under ? 0 : NAVIGATION_Z_INDEX} height={1} flexShrink={0} flexDirection="row" backgroundColor={theme.surface}>
    {start > 0 ? <text fg={theme.dim} onMouseDown={() => onManage()}>‹ </text> : null}
    {tabs.slice(start, end).map(({ workspace, label, width: tabWidth }, offset) => {
      const selected = workspace.id === space.activeWorkspaceId
      const index = start + offset
      const background = caps ? fill(index) : selected ? theme.surface3 : theme.surface
      const title = fit(label, tabWidth - 6)
      return <box key={workspace.id} id={`workspace-tab:${workspace.id}`} width={tabWidth} height={1} marginRight={gap} flexShrink={0} flexDirection="row" backgroundColor={background} onMouseDown={event => {
        event.stopPropagation(); if (event.button === 0) context.controller.activate(space.id, workspace.id); else if (event.button === 2) onManage(workspace.id)
      }}>
        {caps
          ? <text fg={background} bg={caps.joined && offset > 0 ? background : theme.surface}>{caps.joined && offset > 0 ? ' ' : caps.left}</text>
          : <text fg={selected ? theme.cyan : theme.border}>[</text>}
        {/* Center across the whole interior; the close control takes no layout space. */}
        <SpanText width={tabWidth - 2} textAlign="center" fg={caps ? theme.text : selected ? theme.cyan : theme.muted} wrapMode="none">{selected ? <b>{title}</b> : title}</SpanText>
        {caps
          ? <text fg={background} bg={caps.joined && index + 1 < end ? fill(index + 1) : theme.surface}>{caps.right}</text>
          : <text fg={selected ? theme.cyan : theme.border}>]</text>}
        <box id={`workspace-close:${workspace.id}`} position="absolute" right={1} top={0} width={2} height={1} onMouseDown={event => { if (event.button === 0) { event.stopPropagation(); onManage(workspace.id, true) } }}><text fg={theme.dim}>{` ${tuiIcon(iconSet, 'error', '×')}`}</text></box>
      </box>
    })}
    {end < tabs.length ? <text fg={theme.dim} onMouseDown={() => onManage()}>› </text> : null}
    <box id="workspace-add" width={3} height={1} flexShrink={0} onMouseDown={event => { if (event.button === 0) { event.stopPropagation(); context.controller.addWorkspace(space.id) } }}><text fg={theme.cyan}>{tuiControlLabel(iconSet, ' + ')}</text></box>
    {storageWarning ? <text fg={theme.red} onMouseDown={() => onManage()}> ! restore/save </text> : null}
    <box id="workspace-menu" width={6} height={1} flexShrink={0} onMouseDown={event => { if (event.button === 0) { event.stopPropagation(); onManage() } }}><text fg={theme.muted}>{iconSet === 'standard' ? 'menu' : `${tuiIcon(iconSet, 'commands', '')} menu`}</text></box>
  </box>
}
export function WorkspaceLauncher({ theme, cwd, onOpenSession, onNewAgent, onTerminal, onLayout }: { theme: TuiThemePalette; cwd: string; onOpenSession: () => void; onNewAgent: () => void; onTerminal: () => void; onLayout: () => void }) {
  return <box id="workspace-launcher" flexGrow={1} flexDirection="column" padding={2}>
    <text fg={theme.cyan}>New workspace</text><text fg={theme.dim} wrapMode="word">{cwd}</text><box height={1}/>
    {([['open-session', '[1] Open session', onOpenSession], ['start-agent', '[2] Start agent', onNewAgent], ['open-terminal', '[3] Open terminal', onTerminal], ['apply-layout', '[4] Apply saved layout', onLayout]] as const).map(([id, label, action]) => <box id={`workspace-launcher:${id}`} key={id} height={2} onMouseDown={event => { if (event.button === 0) { event.stopPropagation(); action() } }}><text fg={theme.text}>{label}</text></box>)}
  </box>
}
/** Passed as the manager's `initialId` to open it straight on "New space" (the rail's `+`). */
export const NEW_SPACE_ID = 'new-space'

export function SpacesManager({ controller, theme, width, height, initialId: requestedId, closeId, quickSwitch, onClose, onKeyHandlerReady, initialFolder, onBrowseFolder }: {
  controller: SpacesController; theme: TuiThemePalette; width: number; height: number; initialId?: string; closeId?: string; onClose: () => void
  quickSwitch?: boolean
  onKeyHandlerReady: (handler: (key: Key) => boolean) => void
  /** The folder a browse came back with: "New space" opens filled in with it. */
  initialFolder?: string
  /** Tab on "New space" (or a click on its hint): pick the folder in the Files browser, as a new session does. */
  onBrowseFolder?: (from: string) => void
}) {
  const headingIcon = tuiIcon(useTuiPopupIconSet(), 'layout', '')
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const startAdding = requestedId === NEW_SPACE_ID
  const initialId = startAdding ? undefined : requestedId
  const [switchOnly, setSwitchOnly] = useState(Boolean(quickSwitch && state.spaces.length && !startAdding && !closeId))
  const rows = useMemo(() => state.spaces.flatMap(space => {
    const row = { id: space.id, label: space.name, space, workspace: null as Workspace | null }
    return switchOnly ? [row] : [row, ...space.workspaces.map(workspace => ({ id: workspace.id, label: `  ${workspace.name}`, space, workspace }))]
  }), [state.spaces, switchOnly])
  const activeSpace = controller.activeSpace()
  const initialRow = initialId ?? (switchOnly ? activeSpace?.id : controller.activeWorkspace()?.id)
  const [query, setQuery] = useState('')
  const [heldId, setHeldId] = useState<string | null>(initialRow ?? null)
  const [cursor, setCursor] = useState(() => Math.max(0, rows.findIndex(row => row.id === initialRow)))
  const [edit, setEdit] = useState<{ kind: 'space' | 'rename'; id?: string; text: string } | null>(
    state.spaces.length && !startAdding ? null : { kind: 'space', text: initialFolder ?? controller.activeSpace()?.cwd ?? controller.launchCwd })
  const [confirm, setConfirm] = useState<{ id: string; lines: string[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const filtered = rows.filter(row => `${row.label} ${row.space.cwd}`.toLowerCase().includes(query.toLowerCase()))
  const heldIndex = heldId ? filtered.findIndex(row => row.id === heldId) : -1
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
    controller.close(id); setConfirm(null)
    if (!controller.activeSpace()) setEdit({ kind: 'space', text: controller.launchCwd })
  }
  const requestClose = (id: string) => {
    const workspaces = controller.workspacesFor(id)
    for (const workspace of workspaces) controller.runtime(workspace).flushers.forEach(flush => flush())
    const lines = workspaceResources(workspaces.map(workspace => workspace.id)).filter(resource => resource.running).map(resource => `Stop terminal/process: ${resource.label}`)
    for (const workspace of workspaces) lines.push(...workspaceCloseWarnings(workspace.name, controller.runtime(workspace).snapshot()))
    if (lines.length) setConfirm({ id, lines }); else closeItem(id)
  }
  useEffect(() => { if (closeId) requestClose(closeId) }, [])
  const submit = () => {
    if (!edit) return
    try {
      if (edit.kind === 'rename' && edit.id) controller.rename(edit.id, edit.text)
      else {
        const cwd = path.resolve(controller.launchCwd, edit.text.trim().replace(/^~(?=\/|$)/, process.env.HOME ?? '~'))
        if (!existsSync(cwd) || !statSync(cwd).isDirectory()) throw new Error('Choose an existing project directory')
        controller.addSpace(cwd)
      }
      setEdit(null); setError(null); onClose()
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to update spaces') }
  }
  const handle = useCallback((key: Key): boolean => {
    if (edit) {
      if (key.name === 'escape') { if (state.spaces.length) setEdit(null); else onClose(); return true }
      if (key.name === 'return') { submit(); return true }
      if (key.name === 'tab' && edit.kind === 'space' && onBrowseFolder) { onBrowseFolder(edit.text); return true }
      return false
    }
    if (confirm) { if (key.name === 'y' || key.name === 'return') closeItem(confirm.id); else if (key.name === 'escape' || key.name === 'n') setConfirm(null); return true }
    if (key.name === 'escape') { onClose(); return true }
    if (key.name === 'down') { setHeldId(null); setCursor(Math.min(index + 1, filtered.length - 1)); return true }
    if (key.name === 'up') { setHeldId(null); setCursor(Math.max(0, index - 1)); return true }
    if (key.name === 'return' && selected) { controller.activate(selected.space.id, selected.workspace?.id); onClose(); return true }
    if (switchOnly) {
      if (key.ctrl && key.name === 'g') { manageSpaces(); return true }
      return false
    }
    if (key.ctrl && key.name === 'n') { if (selected) controller.addWorkspace(selected.space.id); onClose(); return true }
    if (key.ctrl && key.name === 'a') { setEdit({ kind: 'space', text: controller.activeSpace()?.cwd ?? controller.launchCwd }); return true }
    if (key.ctrl && key.name === 'r' && selected) { setEdit({ kind: 'rename', id: selected.id, text: selected.workspace?.name ?? selected.space.name }); return true }
    if (key.ctrl && key.name === 'x' && selected) { requestClose(selected.id); return true }
    if (key.ctrl && (key.name === 'left' || key.name === 'right') && selected) { setHeldId(selected.id); controller.move(selected.id, key.name === 'left' ? -1 : 1); return true }
    return false
  }, [edit, confirm, selected, index, filtered.length, state, controller, onClose, onBrowseFolder, switchOnly, manageSpaces])
  useEffect(() => { onKeyHandlerReady(handle) }, [handle, onKeyHandlerReady])
  const popWidth = Math.max(24, Math.min(width - 2, switchOnly ? 68 : 90))
  const popHeight = Math.max(10, Math.min(height - 2, switchOnly ? rows.length + 8 : 28, 28))
  const pageSize = Math.max(1, popHeight - 8); const start = Math.floor(index / pageSize) * pageSize
  return <box id="spaces-manager" position="absolute" left={Math.max(0, Math.floor((width - popWidth) / 2))} top={Math.max(0, Math.floor((height - popHeight) / 2))} width={popWidth} height={popHeight} border borderStyle="rounded" borderColor={theme.cyan} backgroundColor={theme.surface} zIndex={MODAL_CONTENT_Z_INDEX} paddingX={1} flexDirection="column">
    <text fg={theme.cyan}>{headingIcon ? `${headingIcon} ` : ''}{confirm ? 'Close workspace / space' : edit ? edit.kind === 'space' ? 'New space · project directory' : 'Rename' : switchOnly ? 'Switch Space' : 'Spaces and workspaces'}</text>
    {edit ? <input id="spaces-manager:edit" focused value={edit.text} onInput={text => setEdit({ ...edit, text })} /> : confirm ? <scrollbox flexGrow={1} scrollY>{confirm.lines.map((line, index) => <text key={index} fg={theme.amber} wrapMode="word">{line}</text>)}<text fg={theme.dim}>Agent sessions will continue running.</text></scrollbox> : <>
      <input id="spaces-manager:search" focused value={query} onInput={text => { setQuery(text); setHeldId(null); setCursor(0) }} placeholder={switchOnly ? 'Search Spaces…' : 'Search spaces or workspaces…'} />
      <box flexGrow={1} flexDirection="column">
        {switchOnly && filtered.length === 0 ? <text fg={theme.dim}>No matching Spaces</text> : null}
        {filtered.slice(start, start + pageSize).map((row, offset) => <box key={row.id} height={1} backgroundColor={start + offset === index ? theme.surface3 : theme.surface} onMouseDown={event => { if (event.button === 0) { event.stopPropagation(); controller.activate(row.space.id, row.workspace?.id); onClose() } }}><text fg={row.workspace ? theme.text : theme.cyan} wrapMode="none">{fit(`${switchOnly && row.id === activeSpace?.id ? '✓ ' : ''}${row.label} · ${row.space.cwd}`, popWidth - 4)}</text></box>)}
      </box>
    </>}
    {error || controller.persistenceError || controller.recoveryWarning ? <text fg={theme.red} wrapMode="word">{error ?? controller.persistenceError ?? controller.recoveryWarning}</text> : null}
    {edit?.kind === 'space' && onBrowseFolder ? <box id="spaces-manager:browse" height={1} flexShrink={0} flexDirection="row"
      onMouseDown={event => { if (event.button === 0) { event.stopPropagation(); onBrowseFolder(edit.text) } }}>
      <text fg={theme.cyan} wrapMode="none" selectable={false}>→ Browse folders…</text>
    </box> : null}
    {switchOnly ? <box id="spaces-manager:manage" height={1} onMouseDown={event => {
      if (event.button === 0) { event.stopPropagation(); manageSpaces() }
    }}><text fg={theme.cyan}>Ctrl+G Manage Spaces</text></box> : null}
    <KeyHints theme={theme} wrap hint={confirm ? 'Enter/y close · Escape/n cancel' : edit ? edit.kind === 'space' && onBrowseFolder ? 'Enter add · Tab browse folders · Escape cancel' : 'Enter save · Escape cancel' : switchOnly ? '↑↓ select · Enter switch · Esc close' : SPACES_MANAGER_HINT} />
  </box>
}
export const WorkspaceTabs = steady(WorkspaceTabsView, ['onManage'])
export const SpacesRail = steady(SpacesRailView, ['onManage'])
