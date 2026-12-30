/** @jsxImportSource @opentui/react */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { TuiThemePalette } from '../theme'
import { useAppState } from './workspaceContext'
import type { SpacesController } from './spacesStore'
import { overviewRows, workspaceOverview, subscribeWorkspaceOverview, type OverviewNode } from './workspaceOverviewData'
import { overviewStep, type CardDirection } from '../../lib/spaces/cards'
import { ScrollRows } from './ScrollRows'
import { shortPath, spacesCount } from '../../lib/spaces/list'
import { WorkspaceTiles, overviewSelectionKey, tileColumns, tileHeights, tilesOf, tileWidths, windowAbout } from './WorkspaceTiles'
import { sidebarQuietColor } from './app/SidebarChrome'
import { TextAttributes, type MouseEvent } from '@opentui/core'
import { useStableEvent } from './useStableEvent'
import { MODAL_CONTENT_Z_INDEX } from './layers'
import { fitText } from './textLayout'
import { KeyHints } from './mouseKeys'

type Key = { name: string; sequence: string; ctrl: boolean; shift: boolean }
export function WorkspaceOverview({
  controller,
  theme,
  width,
  height,
  onClose,
  onPick,
  onMove,
  onShelf,
  onShelfMany,
  onRestoreMany,
  onBatchAction,
  recentOnly,
  onCreate,
  onManage,
  onKeyHandlerReady,
}: {
  /** E: rename, reorder or close the chosen workspace. */
  onManage?: (workspaceId: string) => void
  /** N: name a new workspace in this space. Shift+N: a new space. */
  onCreate?: (spaceId: string | null) => void
  recentOnly?: boolean
  controller: SpacesController
  theme: TuiThemePalette
  width: number
  height: number
  onMove?: (node: OverviewNode) => void
  onShelf?: (node: OverviewNode) => void
  onShelfMany?: (nodes: OverviewNode[]) => void
  onRestoreMany?: (nodes: OverviewNode[]) => void
  onBatchAction?: (action: 'tab' | 'float' | 'close' | 'move', nodes: OverviewNode[], destinationWorkspaceId?: string) => void
  onClose: () => void
  onPick: (node: OverviewNode) => void
  onKeyHandlerReady: (handler: (key: Key) => boolean) => void
}) {
  const [visits] = useAppState<Array<{ workspaceId: string; target: string }>>('recentWindowVisits', [])
  const recent = recentOnly ? visits : undefined
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const attention = useSyncExternalStore(controller.subscribeAttention, controller.getAttentionVersion, controller.getAttentionVersion)
  const [revision, setRevision] = useState(0)
  useEffect(() => subscribeWorkspaceOverview(controller, () => setRevision((value) => value + 1)), [controller, state])
  const [query, setQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  // Unmoved, it is on the workspace you are in, however far down the list that is.
  const [cursor, setCursor] = useState<number | null>(null)
  const [selectedTargets, setSelectedTargets] = useState<Set<string>>(new Set())
  const [menuStep, setMenuStep] = useState<'closed' | 'actions' | 'destination' | 'review'>('closed')
  const [actionCursor, setActionCursor] = useState(0)
  const [chosenAction, setChosenAction] = useState<'tab' | 'float' | 'close' | 'move'>('tab')
  const [destinationCursor, setDestinationCursor] = useState(0)
  const [destinationWorkspaceId, setDestinationWorkspaceId] = useState<string | undefined>()
  const nodes = useMemo(() => workspaceOverview(controller), [controller, state, revision, attention])
  const rows = useMemo(() => {
    // A space names its workspaces' tiles, and the shelf is part of its workspace: neither is a place to stop.
    if (!recent) return overviewRows(nodes, new Set(), query).filter((row) => row.workspaceId && !row.id.startsWith('shelf:'))
    const all = overviewRows(nodes, new Set(), '')
    const visits = recent.flatMap((visit) => {
      const node = all.find((row) => row.workspaceId === visit.workspaceId && row.target === visit.target)
      const workspace = all.find((row) => row.id === `workspace:${visit.workspaceId}`)
      return node ? [{ ...node, title: `${workspace?.title ?? ''} / ${node.title}`, depth: 0, children: [], parent: undefined }] : []
    })
    const terms = query.toLowerCase().trim().split(/\s+/)
    return visits.filter((row) => terms.every((term) => `${row.title} ${row.detail}`.toLowerCase().includes(term)))
  }, [nodes, query, recent])
  const allTargets = useMemo(() => {
    const found = new Map<string, OverviewNode>()
    const visit = (items: OverviewNode[]) =>
      items.forEach((item) => {
        if (item.target && !item.shelved) found.set(overviewSelectionKey(item), item)
        visit(item.children)
      })
    visit(nodes)
    return found
  }, [nodes])
  const selectedNodes = [...selectedTargets].map((key) => allTargets.get(key)).filter((node): node is OverviewNode => Boolean(node))
  const sameWorkspace = selectedNodes.length > 0 && selectedNodes.every((node) => node.workspaceId === selectedNodes[0]?.workspaceId)
  const actions = ['tab', 'float', 'close', 'move'] as const
  const workspaces = nodes.flatMap((space) => space.children)
  const destinations = workspaces.filter((workspace) => workspace.id !== `workspace:${selectedNodes[0]?.workspaceId}`)
  // Unmoved, a search is on the first window it found, and otherwise the choice is where you are.
  const found = query && !recent ? rows.findIndex((row) => row.target && row.matched) : recent ? 0 : rows.findIndex((row) => row.current)
  const index = Math.min(cursor ?? Math.max(0, found), Math.max(0, rows.length - 1))
  const live = useRef({ rows, index })
  useLayoutEffect(() => {
    live.current = { rows, index }
  }, [rows, index])
  const tiles = useMemo(() => tilesOf(controller, nodes, rows), [controller, nodes, rows])
  // Every workspace as a tile where there is room for one, else a list.
  const tiled = !recent && menuStep === 'closed' && width >= 46 && height >= 18
  const columns = tileColumns(workspaces.length, width - 6)
  const chrome = 7
  const heights = tileHeights(tilesOf(controller, nodes, null), columns, tileWidths(columns, width - 6, false).tile, height - 2 - chrome)
  const widths = tileWidths(columns, width - 6, heights.scrolls)
  const popWidth = Math.max(16, tiled ? widths.total + 4 : Math.min(width - 2, 110))
  const inner = popWidth - 4
  // Sized for every workspace, so it stays where it is while a search narrows them.
  const popHeight = Math.max(6, tiled ? Math.min(height - 2, heights.total + chrome) : Math.min(height - 2, 38, Math.max(rows.length + 6, 14)))
  const capacity = Math.max(1, popHeight - 5)
  const titleWidth = Math.floor(inner * 0.6)
  const quiet = sidebarQuietColor(theme)
  const waiting = state.spaces.flatMap((space) => space.workspaces).filter((workspace) => controller.getAttention(workspace.id) === '?').length
  const chosen = rows[index]
  const chosenSpace = state.spaces.find((space) => space.id === chosen?.spaceId)
  const handleKey = useCallback(
    (key: Key) => {
      const { rows, index } = live.current
      const row = rows[index]
      const sequence = (key.sequence || key.name).toLowerCase()
      const step = (name: string): boolean => {
        const upDown = name === 'up' || name === 'down'
        if (!upDown && (recent || (name !== 'left' && name !== 'right'))) return false
        setCursor(
          upDown && !tiled
            ? Math.max(0, Math.min(rows.length - 1, index + (name === 'up' ? -1 : 1)))
            : overviewStep(
                tiles.map((tile) => tile.rows.length + 1),
                tiled ? columns : 1,
                index,
                name as CardDirection,
              ),
        )
        return true
      }
      if (menuStep === 'closed' && key.ctrl && (key.name.toLowerCase() === 'w' || sequence === 'w') && row?.target) {
        onMove?.(row)
        return true
      }
      if (menuStep === 'closed' && searchFocused) {
        if (key.name === 'escape') {
          setSearchFocused(false)
          return true
        }
        if (key.name === 'return') {
          const target = query
            ? (rows.slice(index).find((node) => node.target && node.matched) ?? rows.slice(index).find((node) => node.workspaceId && node.matched) ?? row)
            : row
          if (target) onPick(target)
          return true
        }
        if (key.name === 'tab') {
          setSearchFocused(false)
          return true
        }
        if (step(key.name)) return true
        if (key.name === 'backspace' || key.name === 'delete') {
          setQuery((value) => value.slice(0, -1))
          setCursor(null)
          return true
        }
        if (!key.ctrl && key.sequence.length === 1 && key.sequence >= ' ') {
          setQuery((value) => value + key.sequence)
          setCursor(null)
          return true
        }
        return true
      }
      if (menuStep !== 'closed') {
        if (key.name === 'escape') {
          setMenuStep(menuStep === 'actions' ? 'closed' : menuStep === 'destination' ? 'actions' : chosenAction === 'move' ? 'destination' : 'actions')
          return true
        }
        if (menuStep === 'actions') {
          if (key.name === 'up' || key.name === 'down' || key.name === 'tab') {
            setActionCursor((value) => (value + (key.name === 'up' ? actions.length - 1 : 1)) % actions.length)
            return true
          }
          if (key.name === 'return') {
            const action = actions[actionCursor]!
            setChosenAction(action)
            setMenuStep(action === 'move' ? 'destination' : 'review')
            return true
          }
        } else if (menuStep === 'destination') {
          if (key.name === 'up' || key.name === 'down' || key.name === 'tab') {
            setDestinationCursor((value) => Math.max(0, Math.min(destinations.length - 1, value + (key.name === 'up' ? -1 : 1))))
            return true
          }
          if (key.name === 'return' && destinations[destinationCursor]) {
            setDestinationWorkspaceId(destinations[destinationCursor]!.workspaceId)
            setMenuStep('review')
            return true
          }
        } else if (key.name === 'return') {
          if (sameWorkspace) onBatchAction?.(chosenAction, chosenAction === 'float' ? selectedNodes.slice(0, 1) : selectedNodes, destinationWorkspaceId)
          setMenuStep('closed')
          onClose()
          return true
        }
        return true
      }
      if (key.name === 'escape') {
        onClose()
        return true
      }
      if (key.sequence === '/') {
        setSearchFocused(true)
        return true
      }
      if ((key.name === 'space' || key.sequence === ' ') && row?.target && !row.shelved) {
        const selectionKey = overviewSelectionKey(row)
        setSelectedTargets((previous) => {
          const next = new Set(previous)
          if (next.has(selectionKey)) next.delete(selectionKey)
          else next.add(selectionKey)
          return next
        })
        return true
      }
      if (sequence === 'u') {
        if (row?.target && row.shelved) onPick(row)
        else if (row) {
          const shelved: OverviewNode[] = []
          const visit = (node: OverviewNode) => {
            if (node.shelved && node.target) shelved.push(node)
            node.children.forEach(visit)
          }
          visit(row)
          if (shelved.length) onRestoreMany?.(shelved)
        }
        return true
      }
      if (sequence === 's') {
        if (selectedTargets.size) onShelfMany?.(selectedNodes)
        else if (row?.target && !row.shelved) onShelf?.(row)
        else {
          const scope = row?.workspaceId ? row : (row?.children.find((child) => child.workspaceId) ?? row)
          const targets: OverviewNode[] = []
          const visit = (node: OverviewNode) => {
            if (node.target && !node.shelved) targets.push(node)
            node.children.forEach(visit)
          }
          if (scope) visit(scope)
          if (targets.length) onShelfMany?.(targets)
        }
        return true
      }
      if (sequence === 'a' || sequence === 'm') {
        const targets = selectedTargets.size
          ? [...selectedTargets]
          : row?.target && !row.shelved
            ? [overviewSelectionKey(row)]
            : (() => {
                const found: string[] = []
                const visit = (node: OverviewNode) => {
                  if (node.target && !node.shelved && (!row?.workspaceId || node.workspaceId === row.workspaceId)) found.push(overviewSelectionKey(node))
                  node.children.forEach(visit)
                }
                if (row) visit(row)
                return found
              })()
        if (targets.length) {
          setSelectedTargets(new Set(targets))
          setMenuStep('actions')
          setActionCursor(0)
          return true
        }
      }
      if (key.name === 'tab') {
        setCursor(Math.max(0, Math.min(rows.length - 1, index + (key.shift ? -1 : 1))))
        return true
      }
      if (step(key.name)) return true
      if (key.name === 'pageup' || key.name === 'pagedown') {
        const step = key.name === 'pageup' ? -1 : 1
        const at = tiles.findIndex((tile) => tile.id === row?.workspaceId)
        const next = tiled ? tiles[Math.max(0, Math.min(tiles.length - 1, at + step * columns))]!.from : index + step * 10
        setCursor(Math.max(0, Math.min(rows.length - 1, next)))
        return true
      }
      if (key.name === 'home' || key.name === 'end') {
        setCursor(key.name === 'home' ? 0 : Math.max(0, rows.length - 1))
        return true
      }
      if (sequence === 'n' && !key.ctrl && onCreate) {
        onCreate(key.shift || key.sequence === 'N' ? null : (row?.spaceId ?? null))
        return true
      }
      if (sequence === 'e' && !key.ctrl && onManage && row?.workspaceId) {
        onManage(row.workspaceId)
        return true
      }
      if (key.name === 'return') {
        // Search opens the first matching window rather than its containing space.
        const target = query
          ? (rows.slice(index).find((node) => node.target && node.matched) ?? rows.slice(index).find((node) => node.workspaceId && node.matched) ?? row)
          : row
        if (target) onPick(target)
        return true
      }
      return false
    },
    [
      tiles,
      tiled,
      columns,
      recent,
      onCreate,
      onManage,
      onClose,
      onPick,
      onMove,
      onShelf,
      onShelfMany,
      onRestoreMany,
      query,
      searchFocused,
      menuStep,
      chosenAction,
      actionCursor,
      actions,
      destinations,
      destinationCursor,
      selectedTargets,
      selectedNodes,
      sameWorkspace,
      destinationWorkspaceId,
      onBatchAction,
    ],
  )
  const press = useStableEvent((row: OverviewNode, event: MouseEvent) => {
    if (event.button === 2 && row.target && !row.shelved) onMove?.(row)
    else if (event.button === 0 || row.shelved) onPick(row)
    else return
    event.stopPropagation()
  })
  useEffect(() => {
    onKeyHandlerReady(handleKey)
  }, [handleKey, onKeyHandlerReady])
  return (
    <box
      id="window-switcher"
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
          {menuStep === 'closed' ? (recent ? 'Recent windows' : 'Workspace overview') : 'Window actions · preview'}
        </text>
        <box flexGrow={1} />
        {menuStep === 'closed' && !recent && waiting ? (
          <text id="overview-waiting" marginRight={2} fg={theme.amber} wrapMode="none" selectable={false}>
            {waiting === 1 ? '1 needs you' : `${waiting} need you`}
          </text>
        ) : null}
        {menuStep === 'closed' && !recent && inner >= 60 ? (
          <text fg={quiet} wrapMode="none">
            {selectedTargets.size ? `${selectedTargets.size} marked` : spacesCount(state.spaces)}
          </text>
        ) : null}
        {tiled && onCreate ? (
          <box
            id="overview-new"
            marginLeft={3}
            onMouseDown={(event) => {
              if (event.button !== 0) return
              event.stopPropagation()
              onCreate(chosen?.spaceId ?? null)
            }}
          >
            <text fg={theme.cyan} wrapMode="none" selectable={false}>
              {'+ New'}
            </text>
          </box>
        ) : null}
      </box>
      <text id="window-switcher:query" fg={searchFocused ? theme.cyan : quiet} wrapMode="none">
        {fitText(
          searchFocused ? `Search: ${query}▏` : query ? `Search: ${query} · press / to edit` : 'Press / to search workspaces, windows and projects',
          inner,
        )}
      </text>
      {menuStep === 'closed' ? (
        rows.length === 0 ? (
          <text flexGrow={1} fg={quiet}>
            No matching windows
          </text>
        ) : tiled ? (
          <>
            <WorkspaceTiles
              theme={theme}
              tiles={tiles}
              columns={columns}
              width={widths.tile}
              height={heights.tile}
              chosen={chosen}
              marked={selectedTargets}
              onPress={press}
            />
            <text id="overview-chosen" height={1} flexShrink={0} fg={theme.muted} wrapMode="none" selectable={false}>
              {fitText(
                chosen?.target
                  ? `${chosen.title} · ${[windowAbout(chosen), chosen.detail === 'window' ? '' : chosen.detail].filter(Boolean).join(' · ')}`
                  : `${shortPath(chosenSpace?.cwd ?? '')} · ${chosen?.detail ?? ''}`,
                inner,
              )}
            </text>
          </>
        ) : (
          <ScrollRows
            id="overview-list"
            theme={theme}
            count={rows.length}
            index={index}
            room={capacity}
            follow={query}
            renderRow={(position, taken) => {
              const row = rows[position]!
              const marked = selectedTargets.has(overviewSelectionKey(row)),
                on = position === index
              const space = row.target ? '' : `${nodes.find((node) => node.spaceId === row.spaceId)?.title ?? ''} / `
              return (
                <box
                  key={row.id}
                  id={`overview-node:${row.id}`}
                  height={1}
                  flexShrink={0}
                  flexDirection="row"
                  backgroundColor={on ? theme.surface3 : undefined}
                  onMouseDown={(event) => press(row, event)}
                >
                  <text
                    fg={marked ? theme.amber : on || row.current ? theme.cyan : row.hidden ? quiet : theme.text}
                    attributes={row.target ? TextAttributes.NONE : TextAttributes.BOLD}
                    wrapMode="none"
                    selectable={false}
                  >
                    {fitText(`${marked ? '✓ ' : ''}${'  '.repeat(recent ? 0 : row.depth - 1)}${space}${row.title}`, titleWidth)}
                  </text>
                  <text fg={on ? theme.muted : quiet} wrapMode="none" selectable={false}>
                    {fitText(` ${row.current ? 'here · ' : ''}${windowAbout(row) || row.detail}`, inner - titleWidth - taken)}
                  </text>
                </box>
              )
            }}
          />
        )
      ) : (
        <box flexGrow={1} flexDirection="column" paddingY={1}>
          {menuStep === 'actions'
            ? actions.map((action, i) => (
                <text key={action} fg={i === actionCursor ? theme.cyan : theme.text}>{`${i === actionCursor ? '›' : ' '} ${action}`}</text>
              ))
            : null}
          {menuStep === 'destination' ? (
            <ScrollRows
              id="overview-destinations"
              theme={theme}
              count={destinations.length}
              index={destinationCursor}
              room={capacity - 2}
              renderRow={(i) => {
                const workspace = destinations[i]!
                return (
                  <text
                    key={workspace.id}
                    height={1}
                    flexShrink={0}
                    wrapMode="none"
                    fg={i === destinationCursor ? theme.cyan : theme.text}
                  >{`${i === destinationCursor ? '›' : ' '} ${nodes.find((space) => space.spaceId === workspace.spaceId)?.title ?? ''} / ${workspace.title}`}</text>
                )
              }}
            />
          ) : null}
          {menuStep === 'review' ? (
            <>
              <text
                fg={theme.text}
                wrapMode="word"
              >{`Preview: ${chosenAction === 'float' ? `float 1 of ${selectedNodes.length} selected windows` : `${selectedNodes.length} windows · ${chosenAction}`}${chosenAction === 'move' ? ` to ${destinations.find((item) => item.workspaceId === destinationWorkspaceId)?.title ?? 'workspace'}` : ''}`}</text>
              {(chosenAction === 'float' ? selectedNodes.slice(0, 1) : selectedNodes).slice(0, Math.max(1, capacity - 5)).map((node) => (
                <text key={node.target} fg={theme.dim} wrapMode="none">{`  · ${node.title}`}</text>
              ))}
              {chosenAction === 'float' && selectedNodes.length > 1 ? <text fg={theme.dim}>Other selected windows stay in place.</text> : null}
              {!sameWorkspace ? (
                <text fg={theme.red}>Select windows from one workspace to continue.</text>
              ) : (
                <KeyHints hint={'Enter apply · Esc back'} theme={theme} fg={theme.amber} />
              )}
            </>
          ) : null}
        </box>
      )}
      <KeyHints
        hint={
          menuStep === 'closed'
            ? chosen?.shelved
              ? 'Enter restore · ←→ workspace · ↑↓ window · / search · Esc close'
              : chosen?.target
                ? 'Enter open · Space mark · A actions · S shelf · Ctrl+W move · ←→ workspace · ↑↓ window · / search · Esc close'
                : `Enter open · ←→ workspace · ↑↓ window · ${onCreate ? 'N new workspace · Shift+N new space · ' : ''}${onManage ? 'E manage · ' : ''}A actions · S shelf · U restore · / search · Esc close`
            : '↑↓ choose · Enter preview/apply · Esc back'
        }
        theme={theme}
        fg={theme.dim}
        width={inner}
        wrap={popHeight >= 20}
      />
    </box>
  )
}
