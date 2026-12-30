'use client'

/**
 * The Web's Spaces and workspaces: the rail's SPACES section, the workspace bar and the
 * "Spaces and workspaces" manager — the terminal app's three surfaces (SpacesNavigation.tsx),
 * over the same list.
 */
import { subscribeSessionsRunning } from '@/lib/web/sessionsRunning'
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from 'react'
import { LayoutGrid, MoreHorizontal, PanelsTopLeft, Pencil, Plus, X } from 'lucide-react'
import type { Session } from '@/lib/types'
import { liveStateKey, liveStatesFromRegistry, type SidebarLiveState } from '@/lib/sessionSidebarModel'
import { SPACES_MANAGER_HINT, spaceLabels } from '@/lib/spaces/labels'
import {
  NEW_SPACE_ID,
  firstMatch,
  folderChoices,
  looksLikePath,
  newWorkspaceSpace,
  nextWorkspaceName,
  shortPath,
  spacesCount,
  spacesRows,
  type SpacesRow,
} from '@/lib/spaces/list'
import type { WebSpace, WebWorkspace, WebWorkspaceTab } from '@/lib/spaces/web'
import { sessionIdentityKey } from '@/lib/sessionIdentity'
import { pathBasename } from '@/lib/projectPaths'
import { fetchJson } from '@/lib/web/batch'
import { cardStep, type CardDirection } from '@/lib/spaces/cards'
import { providerBadge } from '@/lib/providerBadge'
import { LEGACY_SESSION_PROVIDER } from '@/lib/extensions/providers/catalog'
import { providerChipStyle } from '../session-list/presentation'
import './spaces.css'
import type { SpacesModel } from './useSpaces'
import { useWebViewStyle } from '../message-view/webViewStyle'

export { NEW_SPACE_ID }
export type SpacesManagerRequest = {
  /** The overview of every workspace instead of the manager. */
  overview?: boolean
  initialId?: string
  rename?: boolean
  closeId?: string
  quickSwitch?: boolean
}

const MONO = "'IBM Plex Mono', ui-monospace, monospace"

/** Running / needs-input per session, from the registry the sidebar and the terminal app poll. */
export function useLiveSessionStates(visible: boolean): Map<string, SidebarLiveState> {
  const [states, setStates] = useState<Map<string, SidebarLiveState>>(() => new Map())
  useEffect(() => {
    if (!visible) return
    return subscribeSessionsRunning((body) => {
      const next = liveStatesFromRegistry(body)
      setStates((previous) => (previous.size === next.size && [...next].every(([key, value]) => previous.get(key) === value) ? previous : next))
    })
  }, [visible])
  return states
}

/** `?` when a session in the workspace's tabs needs you, `●` while one is running — the terminal app's marks. */
export function workspaceBadges(
  spaces: WebSpace[],
  activeWorkspaceId: string | null,
  activeTabs: Session[],
  live: Map<string, SidebarLiveState>,
): Map<string, string> {
  const badges = new Map<string, string>()
  for (const space of spaces)
    for (const workspace of space.workspaces) {
      const tabs = workspace.id === activeWorkspaceId ? activeTabs : workspace.web.tabs
      const states = tabs.map((tab) => live.get(liveStateKey(tab)))
      badges.set(workspace.id, states.includes('needs-input') ? '?' : states.includes('running') ? '●' : '')
    }
  return badges
}
const spaceBadge = (space: WebSpace, badges: Map<string, string>) => {
  const marks = space.workspaces.map((workspace) => badges.get(workspace.id) ?? '')
  return marks.includes('?') ? '?' : marks.includes('●') ? '●' : ''
}
export const badgeColor = (badge: string) => (badge === '?' ? 'var(--amber)' : badge === '!' ? 'var(--red)' : 'var(--green)')

const iconButton: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 20,
  height: 20,
  border: 'none',
  borderRadius: 4,
  background: 'transparent',
  color: 'var(--text-3)',
  cursor: 'pointer',
  padding: 0,
}

export function SidebarSpaces({
  spaces,
  badges,
  onManage,
}: {
  spaces: SpacesModel
  badges: Map<string, string>
  onManage: (request: SpacesManagerRequest) => void
}) {
  const labels = useMemo(() => spaceLabels(spaces.spaces), [spaces.spaces])
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    listRef.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [spaces.loaded, spaces.activeSpace?.id])
  if (!spaces.loaded) return null
  const header = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px 2px' }}>
      <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.06em', color: 'var(--text-3)' }}>
        SPACES{spaces.spaces.length > 6 ? ` ${spaces.spaces.length}` : ''}
      </span>
      <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
      <button
        type="button"
        aria-label="Workspace overview"
        title="Workspace overview (Alt+Shift+↑)"
        data-testid="spaces-overview"
        style={iconButton}
        onClick={() => onManage({ overview: true })}
      >
        <PanelsTopLeft size={12} />
      </button>
      <button
        type="button"
        aria-label="New space"
        title="New space"
        data-testid="spaces-add"
        style={iconButton}
        onClick={() => onManage({ initialId: NEW_SPACE_ID })}
      >
        <Plus size={13} />
      </button>
      <button
        type="button"
        aria-label="Spaces and workspaces"
        title="Spaces and workspaces"
        data-testid="spaces-menu"
        style={iconButton}
        onClick={() => onManage({})}
      >
        <MoreHorizontal size={13} />
      </button>
    </div>
  )
  return (
    <section aria-label="Spaces" data-testid="sidebar-spaces" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
      {header}
      <div className="spaces-sidebar-list scrollbar-thin" ref={listRef}>
        {spaces.spaces.map((space) => {
          const active = space.id === spaces.activeSpace?.id
          const badge = spaceBadge(space, badges)
          return (
            <button
              key={space.id}
              type="button"
              data-testid={`space-row:${space.id}`}
              aria-current={active || undefined}
              title={space.cwd}
              onClick={() => spaces.activate(space.id)}
              onContextMenu={(event) => {
                event.preventDefault()
                onManage({ initialId: space.id })
              }}
              className="brumby-hover-control"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                width: '100%',
                padding: '3px 12px',
                border: 'none',
                cursor: 'pointer',
                textAlign: 'left',
                background: active ? 'var(--surface-3)' : 'transparent',
                color: active ? 'var(--cyan)' : 'var(--text-3)',
                fontFamily: MONO,
                fontSize: 12,
              }}
            >
              <span aria-hidden style={{ width: 10, color: 'var(--cyan)' }}>
                {active ? '›' : ''}
              </span>
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: active ? 600 : 400 }}>
                {labels.get(space.id) ?? space.name}
              </span>
              {badge ? (
                <span data-space-badge={badge} style={{ color: badgeColor(badge), fontSize: 11 }}>
                  {badge}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
      {spaces.warning || spaces.error ? (
        <div role="alert" style={{ padding: '2px 12px', fontSize: 11, color: 'var(--red)' }}>
          {spaces.error ?? spaces.warning}
        </div>
      ) : null}
    </section>
  )
}

export function WorkspaceBar({
  spaces,
  badges,
  onManage,
}: {
  spaces: SpacesModel
  badges: Map<string, string>
  onManage: (request: SpacesManagerRequest) => void
}) {
  const space = spaces.activeSpace
  const { workspaceSwitcher } = useWebViewStyle()
  const tabsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    tabsRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [spaces.loaded, spaces.activeWorkspace?.id])
  if (!spaces.loaded || !space || !spaces.workspacesEnabled || workspaceSwitcher === false) return null
  return (
    <div
      role="tablist"
      aria-label="Workspaces"
      data-testid="workspace-bar"
      className="brumby-workspace-bar"
      style={{
        display: 'flex',
        alignItems: 'stretch',
        height: 26,
        flexShrink: 0,
        contain: 'inline-size',
        background: 'var(--surface)',
        borderBottom: '1px solid var(--border)',
        fontFamily: MONO,
        fontSize: 12,
      }}
    >
      <div
        ref={tabsRef}
        className="spaces-tabs scrollbar-none"
        onWheel={(event) => {
          if (!event.deltaX) event.currentTarget.scrollLeft += event.deltaY
        }}
      >
        {space.workspaces.map((workspace) => {
          const active = workspace.id === spaces.activeWorkspace?.id
          const badge = badges.get(workspace.id) ?? ''
          return (
            <div
              key={workspace.id}
              role="tab"
              aria-selected={active}
              data-testid={`workspace-tab:${workspace.id}`}
              title={`${workspace.name} · double-click to rename`}
              className="brumby-hover-control"
              onClick={() => spaces.activate(space.id, workspace.id)}
              onContextMenu={(event) => {
                event.preventDefault()
                onManage({ initialId: workspace.id })
              }}
              onDoubleClick={() => onManage({ initialId: workspace.id, rename: true })}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                flexShrink: 0,
                minWidth: 72,
                maxWidth: 160,
                padding: '0 4px 0 10px',
                cursor: 'pointer',
                borderRight: '1px solid var(--border)',
                background: active ? 'var(--surface-3)' : 'transparent',
                color: active ? 'var(--cyan)' : 'var(--text-3)',
                boxShadow: active ? 'inset 0 -2px 0 var(--cyan)' : undefined,
              }}
            >
              {badge ? (
                <span data-workspace-badge={badge} style={{ color: badgeColor(badge), fontSize: 10 }}>
                  {badge}
                </span>
              ) : null}
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{workspace.name}</span>
              <button
                type="button"
                aria-label={`Close workspace ${workspace.name}`}
                data-testid={`workspace-close:${workspace.id}`}
                className="brumby-hover-control brumby-ghost"
                style={{ ...iconButton, width: 16, height: 16, fontSize: 13 }}
                onClick={(event) => {
                  event.stopPropagation()
                  onManage({ closeId: workspace.id })
                }}
              >
                ×
              </button>
            </div>
          )
        })}
      </div>
      <button
        type="button"
        aria-label="New workspace"
        title="New workspace"
        data-testid="workspace-add"
        className="brumby-hover-control"
        style={{ ...iconButton, width: 26, height: 'auto' }}
        onClick={() => {
          void spaces.addWorkspace(space.id).catch(() => {})
        }}
      >
        <Plus size={13} />
      </button>
      <button
        type="button"
        data-testid="workspace-overview"
        className="brumby-hover-control"
        title="Workspace overview (Alt+Shift+↑)"
        onClick={() => onManage({ overview: true })}
        style={{ ...iconButton, width: 'auto', height: 'auto', marginLeft: 'auto', padding: '0 10px', gap: 4, fontFamily: MONO, fontSize: 12 }}
      >
        <PanelsTopLeft size={12} /> overview
      </button>
      <button
        type="button"
        data-testid="workspace-menu"
        className="brumby-hover-control"
        onClick={() => onManage({})}
        style={{ ...iconButton, width: 'auto', height: 'auto', padding: '0 10px', gap: 4, fontFamily: MONO, fontSize: 12 }}
      >
        <LayoutGrid size={12} /> menu
      </button>
    </div>
  )
}

type Row = SpacesRow<WebSpace>
type Edit = { kind: 'space' | 'workspace' | 'rename'; id?: string; text: string; name?: string }
export const titleOf = (tab: WebWorkspaceTab) => tab.customTitle || tab.summary || tab.firstPrompt || 'Untitled session'
/** Sessions a row names before it says how many more there are. */
const SHOWN_SESSIONS = 4

/**
 * Every space, its workspaces and the sessions open in each, with what can be done to them. The
 * `quickSwitch` form is the short list of spaces the Omni bar opens.
 */
export function SpacesManager({
  spaces,
  request,
  projectDirs,
  badges,
  live,
  activeTabs,
  onOpenSession,
  onClose,
}: {
  spaces: SpacesModel
  request: SpacesManagerRequest
  projectDirs: string[]
  onClose: () => void
  badges?: Map<string, string>
  live?: Map<string, SidebarLiveState>
  /** The active workspace's tabs, which are newer than what was last saved of them. */
  activeTabs?: WebWorkspaceTab[]
  onOpenSession?: (tab: WebWorkspaceTab, workspaceId: string) => void
}) {
  const startAdding = request.initialId === NEW_SPACE_ID
  const addingTo = newWorkspaceSpace(request.initialId)
  const initialId = startAdding || addingTo ? undefined : request.initialId
  const [switchOnly, setSwitchOnly] = useState(Boolean(request.quickSwitch && spaces.spaces.length && !startAdding && !addingTo && !request.closeId))
  const activeWorkspaceId = spaces.activeWorkspace?.id ?? null
  const tabsOf = useCallback(
    (workspace: WebWorkspace) => (workspace.id === activeWorkspaceId && activeTabs ? activeTabs : workspace.web.tabs),
    [activeWorkspaceId, activeTabs],
  )
  const contents = useCallback(
    (workspace: { id: string; name: string }) =>
      tabsOf(workspace as WebWorkspace)
        .map(titleOf)
        .join(' '),
    [tabsOf],
  )
  const [query, setQuery] = useState('')
  const [heldId, setHeldId] = useState<string | null>(initialId ?? (switchOnly ? spaces.activeSpace?.id : activeWorkspaceId) ?? null)
  const [cursor, setCursor] = useState(0)
  const [edit, setEditing] = useState<Edit | null>(() => {
    const renamed = request.rename && initialId ? spaces.spaces.flatMap((space) => [space, ...space.workspaces]).find((item) => item.id === initialId) : null
    return renamed
      ? { kind: 'rename', id: renamed.id, text: renamed.name }
      : addingTo
        ? { kind: 'workspace', id: addingTo, text: '' }
        : startAdding || !spaces.spaces.length
          ? { kind: 'space', text: '' }
          : null
  })
  const [confirm, setConfirm] = useState<{ id: string; lines: string[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const setEdit = useCallback((next: Edit | null) => {
    setEditing(next)
    setError(null)
  }, [])
  const inputRef = useRef<HTMLInputElement>(null)
  const selectedRowRef = useRef<HTMLDivElement>(null)
  const filtered = useMemo<Row[]>(() => spacesRows(spaces.spaces, query, switchOnly, contents), [spaces.spaces, query, switchOnly, contents])
  const heldIndex = heldId ? filtered.findIndex((row) => row.id === heldId) : -1
  const index = heldIndex >= 0 ? heldIndex : Math.min(cursor, Math.max(0, filtered.length - 1))
  const selected = filtered[index]
  useEffect(() => {
    inputRef.current?.focus()
  }, [edit?.kind, confirm])
  useEffect(() => {
    selectedRowRef.current?.scrollIntoView({ block: 'nearest' })
  }, [selected?.id, edit, confirm])

  const run = useCallback(
    (work: () => Promise<unknown>, close = false) => {
      setError(null)
      void work()
        .then(() => {
          if (close) onClose()
        })
        .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to update spaces'))
    },
    [onClose],
  )
  const closeItem = useCallback(
    (id: string) => {
      setConfirm(null)
      run(() => spaces.close(id), id === request.closeId)
    },
    [run, spaces, request.closeId],
  )
  const requestClose = useCallback(
    (id: string) => {
      const space = spaces.spaces.find((entry) => entry.id === id)
      const workspaces = space ? space.workspaces : spaces.spaces.flatMap((entry) => entry.workspaces.filter((workspace) => workspace.id === id))
      const lines = workspaces.flatMap((workspace) => workspace.closeWarnings)
      if (lines.length) setConfirm({ id, lines })
      else closeItem(id)
    },
    [spaces.spaces, closeItem],
  )
  const closeRequested = useRef(false)
  useEffect(() => {
    if (request.closeId && !closeRequested.current) {
      closeRequested.current = true
      requestClose(request.closeId)
    }
  }, [request.closeId, requestClose])

  const leaveEdit = () => {
    if (spaces.spaces.length && !startAdding && !addingTo && !request.rename) setEdit(null)
    else onClose()
  }
  const cancelClose = () => {
    if (request.closeId) onClose()
    else setConfirm(null)
  }
  const activate = (row: Row) => {
    spaces.activate(row.space.id, row.workspace?.id)
    onClose()
  }
  const renameRow = (row: Row) => setEdit({ kind: 'rename', id: row.id, text: (row.workspace ?? row.space).name })
  const newSpace = () => setEdit({ kind: 'space', text: '' })
  const newWorkspace = (spaceId = selected?.space.id ?? spaces.activeSpace?.id) => {
    if (spaceId) setEdit({ kind: 'workspace', id: spaceId, text: '' })
  }
  const manageSpaces = () => {
    setSwitchOnly(false)
    setQuery('')
    setCursor(0)
    setHeldId(activeWorkspaceId)
    inputRef.current?.focus()
  }
  const labels = useMemo(() => spaceLabels(spaces.spaces), [spaces.spaces])
  const listRef = useRef<HTMLDivElement>(null)
  const select = (position: number) => {
    setHeldId(null)
    setCursor(Math.max(0, Math.min(filtered.length - 1, position)))
  }
  const go = (direction: CardDirection) => {
    // The page decides how many cards share a line, so it is asked.
    const grid = listRef.current?.querySelector('.spaces-cards')
    const columns = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 1
    select(cardStep(filtered, switchOnly ? 1 : columns, index, direction))
  }
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const key = event.key
    const handled = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    if (edit) {
      if (key === 'Escape') {
        handled()
        leaveEdit()
      }
      return
    }
    if (confirm) {
      if (key === 'y' || key === 'Enter') {
        handled()
        closeItem(confirm.id)
      } else if (key === 'Escape' || key === 'n') {
        handled()
        cancelClose()
      }
      return
    }
    const ctrl = event.ctrlKey || event.metaKey
    // A focused button keeps its own Enter.
    if (key === 'Enter' && event.target !== inputRef.current) return
    if (key === 'Escape') {
      handled()
      onClose()
    } else if (key === 'ArrowDown' && !ctrl) {
      handled()
      go('down')
    } else if (key === 'ArrowUp' && !ctrl) {
      handled()
      go('up')
    } else if ((key === 'ArrowLeft' || key === 'ArrowRight') && !ctrl && !query && !switchOnly) {
      handled()
      go(key === 'ArrowLeft' ? 'left' : 'right')
    } else if (key === 'PageDown' || key === 'PageUp') {
      handled()
      select(index + (key === 'PageDown' ? 10 : -10))
    } else if (key === 'Enter' && selected) {
      handled()
      activate(selected)
    } else if (switchOnly) {
      if (ctrl && key.toLowerCase() === 'g') {
        handled()
        manageSpaces()
      }
    } else if (ctrl && key.toLowerCase() === 'n') {
      handled()
      newWorkspace()
    } else if (ctrl && key.toLowerCase() === 'a') {
      handled()
      newSpace()
    } else if (ctrl && key.toLowerCase() === 'r' && selected) {
      handled()
      renameRow(selected)
    } else if (ctrl && key.toLowerCase() === 'x' && selected) {
      handled()
      requestClose(selected.id)
    } else if (ctrl && (key === 'ArrowLeft' || key === 'ArrowRight') && selected) {
      handled()
      setHeldId(selected.id)
      run(() => spaces.move(selected.id, key === 'ArrowLeft' ? -1 : 1))
    }
  }

  const browsing = !edit && !confirm
  const title = confirm
    ? 'Close workspace / space'
    : edit
      ? edit.kind === 'space'
        ? 'New space'
        : edit.kind === 'workspace'
          ? 'New workspace'
          : 'Rename'
      : switchOnly
        ? 'Switch Space'
        : 'Spaces and workspaces'
  const size = switchOnly && browsing ? 'switch' : edit && edit.kind !== 'space' ? 'prompt' : 'list'
  return (
    <div
      data-testid="spaces-manager-backdrop"
      className="spaces-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="spaces-manager"
        data-size={size}
        style={{ '--spaces-columns': Math.min(3, Math.max(2, ...spaces.spaces.map((space) => space.workspaces.length + 1))) } as CSSProperties}
        className="spaces-dialog"
        onKeyDown={onKeyDown}
      >
        <header className="spaces-header">
          <LayoutGrid size={15} aria-hidden />
          <h2>{title}</h2>
          {browsing && !switchOnly ? <span className="spaces-count">{spacesCount(spaces.spaces)}</span> : null}
          <span className="spaces-gap" />
          {browsing && switchOnly ? (
            <button type="button" className="spaces-button" onClick={manageSpaces}>
              Manage Spaces
            </button>
          ) : null}
          {browsing && !switchOnly ? (
            <>
              <button type="button" className="spaces-button" data-testid="spaces-manager-new-space" onClick={newSpace}>
                <Plus size={13} aria-hidden />
                New space
              </button>
            </>
          ) : null}
          <button type="button" className="spaces-icon" aria-label="Close" onClick={onClose}>
            <X size={15} aria-hidden />
          </button>
        </header>
        {edit?.kind === 'space' ? (
          <NewSpaceForm
            spaces={spaces.spaces}
            projectDirs={projectDirs}
            inputRef={inputRef}
            onCancel={leaveEdit}
            onSubmit={(folder, name) => run(() => spaces.addSpace(folder, name || undefined), true)}
          />
        ) : edit ? (
          <form
            className="spaces-form"
            onSubmit={(event) => {
              event.preventDefault()
              if (edit.kind === 'rename') run(() => spaces.rename(edit.id!, edit.text), true)
              else run(() => spaces.addWorkspace(edit.id!, edit.text.trim() || undefined), true)
            }}
          >
            {edit.kind === 'workspace' ? (
              <label>
                Space
                <select value={edit.id} onChange={(event) => setEdit({ ...edit, id: event.target.value })}>
                  {spaces.spaces.map((space) => (
                    <option key={space.id} value={space.id}>
                      {labels.get(space.id) ?? space.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label>
              Name
              <input
                ref={inputRef}
                data-testid="spaces-manager-edit"
                value={edit.text}
                maxLength={60}
                onChange={(event) => setEdit({ ...edit, text: event.target.value })}
                placeholder={
                  edit.kind === 'workspace'
                    ? `Leave empty for ${nextWorkspaceName(spaces.spaces.find((space) => space.id === edit.id) ?? { workspaces: [] })}`
                    : undefined
                }
              />
            </label>
            <footer className="spaces-footer">
              <button type="button" className="spaces-button" onClick={leaveEdit}>
                Cancel
              </button>
              <button type="submit" className="spaces-button" data-primary>
                {edit.kind === 'rename' ? 'Rename' : 'Create workspace'}
              </button>
            </footer>
          </form>
        ) : confirm ? (
          <>
            <div className="spaces-list">
              {confirm.lines.map((line, index) => (
                <div key={index} style={{ color: 'var(--amber)' }}>
                  {line}
                </div>
              ))}
              <p className="spaces-note">Agent sessions will continue running.</p>
            </div>
            <input ref={inputRef} aria-label="Confirm" readOnly value="" className="spaces-hidden" />
            <footer className="spaces-footer">
              <button type="button" className="spaces-button" onClick={cancelClose}>
                Cancel
              </button>
              <button type="button" className="spaces-button" data-danger onClick={() => closeItem(confirm.id)}>
                Close
              </button>
            </footer>
          </>
        ) : (
          <>
            <input
              ref={inputRef}
              className="spaces-search"
              data-testid="spaces-manager-search"
              value={query}
              aria-label={switchOnly ? 'Search Spaces' : 'Search spaces or workspaces'}
              placeholder={switchOnly ? 'Search Spaces…' : 'Search spaces, workspaces or sessions…'}
              onChange={(event) => {
                const text = event.target.value
                setQuery(text)
                setHeldId(null)
                setCursor(firstMatch(spacesRows(spaces.spaces, text, switchOnly, contents), text))
              }}
            />
            <div ref={listRef} role="listbox" aria-label={title} className="spaces-list scrollbar-thin">
              {filtered.length === 0 && <div className="spaces-note">{switchOnly ? 'No matching Spaces' : 'No matching spaces, workspaces or sessions'}</div>}
              {filtered.map((row, position) => {
                if (row.workspace) return null
                const { space } = row
                const here = space.id === spaces.activeSpace?.id
                const option = (at: number, id: string) => ({
                  ref: at === index ? selectedRowRef : undefined,
                  role: 'option',
                  'aria-selected': at === index,
                  'data-testid': `spaces-manager-row:${id}`,
                  onMouseDown: (event: ReactMouseEvent) => {
                    if (event.button !== 0 || (event.target as Element).closest('button')) return
                    event.preventDefault()
                    activate(filtered[at]!)
                  },
                })
                const heading = (
                  <div {...option(position, space.id)} aria-current={here || undefined} className="spaces-row spaces-row-space">
                    <span className="spaces-name">{labels.get(space.id) ?? space.name}</span>
                    <span className="spaces-path" title={space.cwd}>
                      <bdi>{shortPath(space.cwd)}</bdi>
                    </span>
                    {switchOnly && here ? <span className="spaces-here">Current</span> : null}
                    {!switchOnly ? <RowActions name={space.name} kind="space" onRename={() => renameRow(row)} onClose={() => requestClose(space.id)} /> : null}
                  </div>
                )
                if (switchOnly) return <Fragment key={space.id}>{heading}</Fragment>
                const end = filtered.findIndex((next, at) => at > position && !next.workspace)
                return (
                  <section key={space.id} role="group" aria-label={labels.get(space.id) ?? space.name} className="spaces-section">
                    {heading}
                    <div className="spaces-cards">
                      {filtered.slice(position + 1, end < 0 ? undefined : end).map(({ workspace, id }, offset) => {
                        const at = position + 1 + offset
                        const tabs = tabsOf(workspace!)
                        const current = id === activeWorkspaceId
                        const badge = badges?.get(id) ?? ''
                        return (
                          <div key={id} {...option(at, id)} aria-current={current || undefined} className="spaces-card">
                            <div className="spaces-card-title">
                              <span className="spaces-name">{workspace!.name}</span>
                              {current ? <span className="spaces-here">Here</span> : null}
                              {badge ? (
                                <span className="spaces-state" style={{ color: badgeColor(badge) }}>
                                  {badge === '?' ? 'Needs you' : 'Running'}
                                </span>
                              ) : null}
                              <RowActions name={workspace!.name} kind="workspace" onRename={() => renameRow(filtered[at]!)} onClose={() => requestClose(id)} />
                            </div>
                            {tabs.length === 0 ? <span className="spaces-note">Nothing open yet</span> : null}
                            {tabs.slice(0, SHOWN_SESSIONS).map((tab) => (
                              <SessionLine
                                key={sessionIdentityKey(tab)}
                                tab={tab}
                                state={live?.get(liveStateKey(tab))}
                                onOpen={
                                  onOpenSession &&
                                  (() => {
                                    onOpenSession(tab, id)
                                    onClose()
                                  })
                                }
                              />
                            ))}
                            {tabs.length > SHOWN_SESSIONS ? <span className="spaces-more">+{tabs.length - SHOWN_SESSIONS} more</span> : null}
                          </div>
                        )
                      })}
                      {!query ? (
                        <button
                          type="button"
                          className="spaces-card spaces-card-new"
                          data-testid={`spaces-manager-new-in:${space.id}`}
                          onClick={() => newWorkspace(space.id)}
                        >
                          <Plus size={15} aria-hidden />
                          New workspace
                        </button>
                      ) : null}
                    </div>
                  </section>
                )
              })}
            </div>
            <div className="spaces-hint">
              {switchOnly ? '↑↓ select · Enter switch · Esc close' : 'Arrows select · Enter open · Ctrl+R rename · Ctrl+X close · Ctrl+←/→ reorder · Esc'}
            </div>
          </>
        )}
        {error || spaces.warning ? (
          <div role="alert" className="spaces-error">
            {error ?? spaces.warning}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function RowActions({ name, kind, onRename, onClose }: { name: string; kind: 'space' | 'workspace'; onRename: () => void; onClose: () => void }) {
  return (
    <span className="spaces-actions">
      <button type="button" className="spaces-icon" aria-label={`Rename ${name}`} title="Rename" onClick={onRename}>
        <Pencil size={13} aria-hidden />
      </button>
      <button type="button" className="spaces-icon" aria-label={`Close ${kind} ${name}`} title="Close" onClick={onClose}>
        <X size={14} aria-hidden />
      </button>
    </span>
  )
}

export function SessionLine({
  tab,
  state,
  asked,
  onOpen,
  chosen,
}: {
  tab: WebWorkspaceTab
  state?: SidebarLiveState
  /** What it was first asked, on a line under its title. */
  asked?: string
  onOpen?: () => void
  chosen?: boolean
}) {
  const provider = tab.provider ?? LEGACY_SESSION_PROVIDER
  const said = state === 'needs-input' ? 'Needs you' : state === 'running' ? 'Running' : ''
  return (
    <button
      type="button"
      className="spaces-session"
      data-chosen={chosen || undefined}
      title={said ? `${titleOf(tab)} · ${said}` : titleOf(tab)}
      disabled={!onOpen}
      onClick={onOpen}
    >
      <span aria-hidden className="spaces-provider" style={{ color: providerChipStyle(provider).color }}>
        {providerBadge(provider)}
      </span>
      <span className="spaces-session-text">
        <span className="spaces-session-title">{titleOf(tab)}</span>
        {asked ? <span className="spaces-session-asked">{asked}</span> : null}
      </span>
      {said ? <span aria-label={said} className="spaces-dot" style={{ background: badgeColor(state === 'needs-input' ? '?' : '●') }} /> : null}
    </button>
  )
}

/** Pick a project your sessions ran in, or type a path and pick from what is inside it. */
function NewSpaceForm({
  spaces,
  projectDirs,
  inputRef,
  onSubmit,
  onCancel,
}: {
  spaces: readonly WebSpace[]
  projectDirs: string[]
  inputRef: RefObject<HTMLInputElement | null>
  onSubmit: (folder: string, name: string) => void
  onCancel: () => void
}) {
  const [text, setText] = useState('')
  const [name, setName] = useState('')
  const [choice, setChoice] = useState(-1)
  const [projects, setProjects] = useState<string[]>(projectDirs)
  const [listing, setListing] = useState<{ text: string; exists: boolean; folders: string[] } | null>(null)
  const chosenRef = useRef<HTMLDivElement>(null)
  const isPath = looksLikePath(text)
  const typedPath = isPath ? text : ''
  useEffect(() => {
    let current = true
    const timer = setTimeout(
      () => {
        void fetchJson(`/api/spaces/folders?path=${encodeURIComponent(typedPath)}`).then(
          ({ ok, body }) => {
            const found = body as { exists: boolean; folders: string[] } | null
            if (!current || !ok || !Array.isArray(found?.folders)) return
            if (typedPath) setListing({ text: typedPath, ...found })
            else setProjects((known) => [...new Set([...found.folders, ...known])])
          },
          () => {},
        ) // the path can still be typed
      },
      typedPath ? 80 : 0,
    )
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [typedPath])
  const choices = useMemo(() => folderChoices(text, projects, listing?.folders ?? [], spaces), [text, projects, listing, spaces])
  const picked = Math.min(choice < 0 && !isPath && text.trim() ? 0 : choice, choices.length - 1)
  const folder = picked >= 0 ? choices[picked]!.path : isPath ? text.trim() : ''
  useEffect(() => {
    chosenRef.current?.scrollIntoView({ block: 'nearest' })
  }, [picked])
  const type = (next: string) => {
    setText(next)
    setChoice(-1)
  }
  const missing = picked < 0 && listing?.text === text && !listing.exists
  return (
    <form
      className="spaces-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (folder) onSubmit(folder, name.trim())
      }}
    >
      <label>
        Project or folder
        <input
          ref={inputRef}
          data-testid="spaces-manager-edit"
          value={text}
          placeholder="A project’s name, or a path such as ~/Documents"
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-expanded={choices.length > 0}
          aria-controls="spaces-folders"
          aria-activedescendant={picked >= 0 ? `spaces-folder-${picked}` : undefined}
          onChange={(event) => type(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              setChoice(Math.max(-1, Math.min(choices.length - 1, picked + (event.key === 'ArrowDown' ? 1 : -1))))
            }
            // Tab goes into the folder chosen, as a shell completes a path; with none chosen it moves on.
            else if (event.key === 'Tab' && !event.shiftKey && isPath && choices.length && (picked >= 0 || !listing?.exists)) {
              event.preventDefault()
              type(`${choices[Math.max(0, picked)]!.path}/`)
            }
          }}
        />
      </label>
      <div id="spaces-folders" role="listbox" aria-label="Folders" className="spaces-list spaces-folders scrollbar-thin">
        {choices.map(({ path, note }, position) => (
          <div
            key={path}
            id={`spaces-folder-${position}`}
            ref={position === picked ? chosenRef : undefined}
            role="option"
            aria-selected={position === picked}
            data-testid="spaces-folder"
            className="spaces-row"
            onMouseDown={(event) => {
              event.preventDefault()
              setChoice(position)
            }}
            onDoubleClick={() => onSubmit(path, name.trim())}
          >
            <span className="spaces-name">{pathBasename(path)}</span>
            <span className="spaces-path" title={path}>
              <bdi>{shortPath(path)}</bdi>
            </span>
            {note ? <span className="spaces-note">{note}</span> : null}
          </div>
        ))}
        {choices.length === 0 ? (
          <div className="spaces-note">
            {isPath ? 'No folders inside' : text.trim() ? 'No project by that name. Type a path to use any folder.' : 'Type a path to use any folder.'}
          </div>
        ) : null}
      </div>
      <label>
        Name
        <input
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          placeholder={folder ? pathBasename(folder) || 'The folder’s name' : 'The folder’s name'}
        />
      </label>
      <footer className="spaces-footer">
        <span className="spaces-outcome">{!folder ? '' : missing ? 'No such folder yet' : shortPath(folder)}</span>
        <button type="button" className="spaces-button" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="spaces-button" data-primary disabled={!folder}>
          Create space
        </button>
      </footer>
    </form>
  )
}

/** Ctrl+Shift+S opens the manager; Alt+Shift+←/→ steps through the space's workspaces (Shift+←/→ in the terminal app). */
export function useSpacesShortcuts(spaces: SpacesModel, openManager: (request: SpacesManagerRequest) => void) {
  const latest = useRef({ spaces, openManager })
  latest.current = { spaces, openManager }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { spaces, openManager } = latest.current
      if (event.ctrlKey && event.shiftKey && !event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault()
        openManager({})
        return
      }
      if (event.altKey && event.shiftKey && event.key === 'ArrowUp') {
        event.preventDefault()
        openManager({ overview: true })
        return
      }
      if (event.altKey && event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        const space = spaces.activeSpace
        if (!space || space.workspaces.length < 2) return
        const at = space.workspaces.findIndex((workspace) => workspace.id === spaces.activeWorkspace?.id)
        const next = space.workspaces[(at + (event.key === 'ArrowLeft' ? -1 : 1) + space.workspaces.length) % space.workspaces.length]!
        event.preventDefault()
        spaces.activate(space.id, next.id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
