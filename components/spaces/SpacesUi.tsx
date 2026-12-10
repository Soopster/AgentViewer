'use client'

/**
 * The Web's Spaces and workspaces: the rail's SPACES section, the workspace bar and the
 * "Spaces and workspaces" manager — the terminal app's three surfaces (SpacesNavigation.tsx),
 * over the same list.
 */
import { readSessionsRunning } from '@/lib/web/sessionsRunning'
import { startPoll } from '@/lib/web/poll'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { LayoutGrid, MoreHorizontal, Plus } from 'lucide-react'
import type { Session } from '@/lib/types'
import { liveStateKey, liveStatesFromRegistry, type SidebarLiveState } from '@/lib/sessionSidebarModel'
import { SPACES_MANAGER_HINT, spaceLabels } from '@/lib/spaces/labels'
import type { WebSpace, WebWorkspace } from '@/lib/spaces/web'
import type { SpacesModel } from './useSpaces'
import { useWebViewStyle } from '../message-view/webViewStyle'

/** Passed as the manager's `initialId` to open it straight on "New space" (the rail's `+`). */
export const NEW_SPACE_ID = 'new-space'
export type SpacesManagerRequest = { initialId?: string; closeId?: string; quickSwitch?: boolean }

const MONO = "'IBM Plex Mono', ui-monospace, monospace"
const LIVE_POLL_MS = 5000

/** Running / needs-input per session, from the registry the sidebar and the terminal app poll. */
export function useLiveSessionStates(visible: boolean): Map<string, SidebarLiveState> {
  const [states, setStates] = useState<Map<string, SidebarLiveState>>(() => new Map())
  useEffect(() => {
    if (!visible) return
    let cancelled = false
    const stop = startPoll(async () => {
      const response = await readSessionsRunning()
      if (!response.ok || cancelled) return
      const next = liveStatesFromRegistry(response.body as Parameters<typeof liveStatesFromRegistry>[0])
      setStates(previous => previous.size === next.size && [...next].every(([key, value]) => previous.get(key) === value) ? previous : next)
    }, LIVE_POLL_MS)
    return () => { cancelled = true; stop() }
  }, [visible])
  return states
}

/** `?` when a session in the workspace's tabs needs you, `●` while one is running — the terminal app's marks. */
export function workspaceBadges(spaces: WebSpace[], activeWorkspaceId: string | null, activeTabs: Session[], live: Map<string, SidebarLiveState>): Map<string, string> {
  const badges = new Map<string, string>()
  for (const space of spaces) for (const workspace of space.workspaces) {
    const tabs = workspace.id === activeWorkspaceId ? activeTabs : workspace.web.tabs
    const states = tabs.map(tab => live.get(liveStateKey(tab)))
    badges.set(workspace.id, states.includes('needs-input') ? '?' : states.includes('running') ? '●' : '')
  }
  return badges
}
const spaceBadge = (space: WebSpace, badges: Map<string, string>) => {
  const marks = space.workspaces.map(workspace => badges.get(workspace.id) ?? '')
  return marks.includes('?') ? '?' : marks.includes('●') ? '●' : ''
}
const badgeColor = (badge: string) => badge === '?' ? 'var(--amber)' : badge === '!' ? 'var(--red)' : 'var(--green)'

const iconButton: CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 20, height: 20, border: 'none', borderRadius: 4, background: 'transparent', color: 'var(--text-3)', cursor: 'pointer', padding: 0 }

export function SidebarSpaces({ spaces, badges, onManage }: { spaces: SpacesModel; badges: Map<string, string>; onManage: (request: SpacesManagerRequest) => void }) {
  const labels = useMemo(() => spaceLabels(spaces.spaces), [spaces.spaces])
  if (!spaces.loaded) return null
  const header = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px 2px' }}>
      <span style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.06em', color: 'var(--text-3)' }}>SPACES</span>
      <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
      <button type="button" aria-label="New space" title="New space" data-testid="spaces-add" style={iconButton} onClick={() => onManage({ initialId: NEW_SPACE_ID })}><Plus size={13} /></button>
      <button type="button" aria-label="Spaces and workspaces" title="Spaces and workspaces" data-testid="spaces-menu" style={iconButton} onClick={() => onManage({})}><MoreHorizontal size={13} /></button>
    </div>
  )
  return (
    <section aria-label="Spaces" data-testid="sidebar-spaces" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
      {header}
      {spaces.spaces.map(space => {
        const active = space.id === spaces.activeSpace?.id
        const badge = spaceBadge(space, badges)
        return (
          <button key={space.id} type="button" data-testid={`space-row:${space.id}`} aria-current={active || undefined} title={space.cwd}
            onClick={() => spaces.activate(space.id)}
            onContextMenu={event => { event.preventDefault(); onManage({ initialId: space.id }) }}
            className="av-hover-control"
            style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', padding: '3px 12px', border: 'none', cursor: 'pointer', textAlign: 'left',
              background: active ? 'var(--surface-3)' : 'transparent', color: active ? 'var(--cyan)' : 'var(--text-3)', fontFamily: MONO, fontSize: 12 }}>
            <span aria-hidden style={{ width: 10, color: 'var(--cyan)' }}>{active ? '›' : ''}</span>
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: active ? 600 : 400 }}>{labels.get(space.id) ?? space.name}</span>
            {badge ? <span data-space-badge={badge} style={{ color: badgeColor(badge), fontSize: 11 }}>{badge}</span> : null}
          </button>
        )
      })}
      {spaces.warning || spaces.error ? <div role="alert" style={{ padding: '2px 12px', fontSize: 11, color: 'var(--red)' }}>{spaces.error ?? spaces.warning}</div> : null}
    </section>
  )
}

export function WorkspaceBar({ spaces, badges, onManage }: { spaces: SpacesModel; badges: Map<string, string>; onManage: (request: SpacesManagerRequest) => void }) {
  const space = spaces.activeSpace
  const { workspaceSwitcher } = useWebViewStyle()
  if (!spaces.loaded || !space || !spaces.workspacesEnabled || workspaceSwitcher === false) return null
  return (
    <div role="tablist" aria-label="Workspaces" data-testid="workspace-bar" className="av-workspace-bar scrollbar-none"
      style={{ display: 'flex', alignItems: 'stretch', height: 26, flexShrink: 0, overflowX: 'auto', background: 'var(--surface)', borderBottom: '1px solid var(--border)', fontFamily: MONO, fontSize: 12 }}>
      {space.workspaces.map(workspace => {
        const active = workspace.id === spaces.activeWorkspace?.id
        const badge = badges.get(workspace.id) ?? ''
        return (
          <div key={workspace.id} role="tab" aria-selected={active} data-testid={`workspace-tab:${workspace.id}`} title={workspace.name} className="av-hover-control"
            onClick={() => spaces.activate(space.id, workspace.id)}
            onContextMenu={event => { event.preventDefault(); onManage({ initialId: workspace.id }) }}
            style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 72, maxWidth: 160, padding: '0 4px 0 10px', cursor: 'pointer', borderRight: '1px solid var(--border)',
              background: active ? 'var(--surface-3)' : 'transparent', color: active ? 'var(--cyan)' : 'var(--text-3)', boxShadow: active ? 'inset 0 -2px 0 var(--cyan)' : undefined }}>
            {badge ? <span data-workspace-badge={badge} style={{ color: badgeColor(badge), fontSize: 10 }}>{badge}</span> : null}
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{workspace.name}</span>
            <button type="button" aria-label={`Close workspace ${workspace.name}`} data-testid={`workspace-close:${workspace.id}`} className="av-hover-control av-ghost" style={{ ...iconButton, width: 16, height: 16, fontSize: 13 }}
              onClick={event => { event.stopPropagation(); onManage({ closeId: workspace.id }) }}>×</button>
          </div>
        )
      })}
      <button type="button" aria-label="New workspace" title="New workspace" data-testid="workspace-add" className="av-hover-control" style={{ ...iconButton, width: 26, height: 'auto' }} onClick={() => { void spaces.addWorkspace(space.id).catch(() => {}) }}><Plus size={13} /></button>
      <button type="button" data-testid="workspace-menu" className="av-hover-control" onClick={() => onManage({})} style={{ ...iconButton, width: 'auto', height: 'auto', padding: '0 10px', gap: 4, fontFamily: MONO, fontSize: 12 }}><LayoutGrid size={12} /> menu</button>
    </div>
  )
}

type Row = { id: string; label: string; space: WebSpace; workspace: WebWorkspace | null }
type Edit = { kind: 'space' | 'rename'; id?: string; text: string }

export function SpacesManager({ spaces, request, projectDirs, onClose }: { spaces: SpacesModel; request: SpacesManagerRequest; projectDirs: string[]; onClose: () => void }) {
  const startAdding = request.initialId === NEW_SPACE_ID
  const initialId = startAdding ? undefined : request.initialId
  const [switchOnly, setSwitchOnly] = useState(Boolean(request.quickSwitch && spaces.spaces.length && !startAdding && !request.closeId))
  const rows = useMemo<Row[]>(() => spaces.spaces.flatMap(space => {
    const row = { id: space.id, label: space.name, space, workspace: null }
    return switchOnly ? [row] : [row, ...space.workspaces.map(workspace => ({ id: workspace.id, label: `  ${workspace.name}`, space, workspace }))]
  }), [spaces.spaces, switchOnly])
  const [query, setQuery] = useState('')
  const [heldId, setHeldId] = useState<string | null>(initialId ?? (switchOnly ? spaces.activeSpace?.id : spaces.activeWorkspace?.id) ?? null)
  const [cursor, setCursor] = useState(0)
  const [edit, setEdit] = useState<Edit | null>(startAdding || !spaces.spaces.length ? { kind: 'space', text: spaces.activeSpace?.cwd ?? '' } : null)
  const [confirm, setConfirm] = useState<{ id: string; lines: string[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const selectedRowRef = useRef<HTMLDivElement>(null)
  const filtered = rows.filter(row => `${row.label} ${row.space.cwd}`.toLowerCase().includes(query.toLowerCase()))
  const heldIndex = heldId ? filtered.findIndex(row => row.id === heldId) : -1
  const index = heldIndex >= 0 ? heldIndex : Math.min(cursor, Math.max(0, filtered.length - 1))
  const selected = filtered[index]
  useEffect(() => { inputRef.current?.focus() }, [edit?.kind, confirm])
  useEffect(() => { if (switchOnly) selectedRowRef.current?.scrollIntoView({ block: 'nearest' }) }, [switchOnly, selected?.id])

  const run = useCallback((work: () => Promise<unknown>, close = false) => {
    setError(null)
    void work().then(() => { if (close) onClose() }).catch(cause => setError(cause instanceof Error ? cause.message : 'Unable to update spaces'))
  }, [onClose])
  const closeItem = useCallback((id: string) => { setConfirm(null); run(() => spaces.close(id)) }, [run, spaces])
  const requestClose = useCallback((id: string) => {
    const space = spaces.spaces.find(entry => entry.id === id)
    const workspaces = space ? space.workspaces : spaces.spaces.flatMap(entry => entry.workspaces.filter(workspace => workspace.id === id))
    const lines = workspaces.flatMap(workspace => workspace.closeWarnings)
    if (lines.length) setConfirm({ id, lines }); else closeItem(id)
  }, [spaces.spaces, closeItem])
  const closeRequested = useRef(false)
  useEffect(() => { if (request.closeId && !closeRequested.current) { closeRequested.current = true; requestClose(request.closeId) } }, [request.closeId, requestClose])

  const submit = () => {
    if (!edit) return
    if (edit.kind === 'rename' && edit.id) run(() => spaces.rename(edit.id!, edit.text), true)
    else run(() => spaces.addSpace(edit.text.trim()), true)
  }
  const activate = (row: Row) => { spaces.activate(row.space.id, row.workspace?.id); onClose() }
  const manageSpaces = () => {
    setSwitchOnly(false)
    setQuery('')
    setCursor(0)
    setHeldId(spaces.activeWorkspace?.id ?? null)
    inputRef.current?.focus()
  }
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const key = event.key
    const handled = () => { event.preventDefault(); event.stopPropagation() }
    if (edit) {
      if (key === 'Escape') { handled(); if (spaces.spaces.length) setEdit(null); else onClose() }
      else if (key === 'Enter') { handled(); submit() }
      return
    }
    if (confirm) {
      if (key === 'y' || key === 'Enter') { handled(); closeItem(confirm.id) }
      else if (key === 'Escape' || key === 'n') { handled(); setConfirm(null) }
      return
    }
    const ctrl = event.ctrlKey || event.metaKey
    if (key === 'Escape') { handled(); onClose() }
    else if (key === 'ArrowDown' && !ctrl) { handled(); setHeldId(null); setCursor(Math.min(index + 1, filtered.length - 1)) }
    else if (key === 'ArrowUp' && !ctrl) { handled(); setHeldId(null); setCursor(Math.max(0, index - 1)) }
    else if (key === 'Enter' && selected) { handled(); activate(selected) }
    else if (switchOnly) {
      if (ctrl && key.toLowerCase() === 'g') { handled(); manageSpaces() }
    }
    else if (ctrl && key.toLowerCase() === 'n') { handled(); if (selected) run(() => spaces.addWorkspace(selected.space.id), true) }
    else if (ctrl && key.toLowerCase() === 'a') { handled(); setEdit({ kind: 'space', text: spaces.activeSpace?.cwd ?? '' }) }
    else if (ctrl && key.toLowerCase() === 'r' && selected) { handled(); setEdit({ kind: 'rename', id: selected.id, text: selected.workspace?.name ?? selected.space.name }) }
    else if (ctrl && key.toLowerCase() === 'x' && selected) { handled(); requestClose(selected.id) }
    else if (ctrl && (key === 'ArrowLeft' || key === 'ArrowRight') && selected) { handled(); setHeldId(selected.id); run(() => spaces.move(selected.id, key === 'ArrowLeft' ? -1 : 1)) }
  }

  const title = confirm ? 'Close workspace / space' : edit ? edit.kind === 'space' ? 'New space · project directory' : 'Rename' : switchOnly ? 'Switch Space' : 'Spaces and workspaces'
  const hint = confirm ? 'Enter/y close · Escape/n cancel' : edit ? 'Enter save · Escape cancel' : switchOnly ? '↑↓ select · Enter switch · Esc close' : SPACES_MANAGER_HINT
  const inputStyle: CSSProperties = { width: '100%', border: 'none', outline: 'none', background: 'transparent', color: 'var(--text)', fontFamily: MONO, fontSize: 13, padding: '4px 0' }
  return (
    <div data-testid="spaces-manager-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'color-mix(in srgb, var(--bg, #000) 45%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div role="dialog" aria-label={title} data-testid="spaces-manager" onKeyDown={onKeyDown}
        style={{ width: switchOnly ? 'min(520px, calc(100vw - 32px))' : 'min(720px, calc(100vw - 32px))',
          height: switchOnly ? 'auto' : 'min(520px, calc(100vh - 32px))', maxHeight: 'min(520px, calc(100vh - 32px))', display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 14px',
          background: 'var(--surface)', border: '1px solid var(--cyan)', borderRadius: 8, boxShadow: '0 20px 60px rgba(0,0,0,0.45)', fontFamily: MONO, fontSize: 13 }}>
        <div style={{ color: 'var(--cyan)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <LayoutGrid size={14} /> {title}
          {switchOnly && <button type="button" className="av-hover-control av-hover-fill" onClick={manageSpaces}
            style={{ marginLeft: 'auto', color: 'var(--text-2)', borderRadius: 4, padding: '2px 6px' }}>Manage Spaces</button>}
        </div>
        {edit ? <>
          <input ref={inputRef} data-testid="spaces-manager-edit" value={edit.text} onChange={event => setEdit({ ...edit, text: event.target.value })} list={edit.kind === 'space' ? 'spaces-manager-dirs' : undefined} style={inputStyle} />
          {edit.kind === 'space' ? <datalist id="spaces-manager-dirs">{projectDirs.map(dir => <option key={dir} value={dir} />)}</datalist> : null}
          <div style={{ flex: 1 }} />
        </> : confirm ? <div style={{ flex: 1, overflow: 'auto' }}>
          {confirm.lines.map((line, index) => <div key={index} style={{ color: 'var(--amber)' }}>{line}</div>)}
          <div style={{ color: 'var(--text-3)' }}>Agent sessions will continue running.</div>
          <input ref={inputRef} aria-label="Confirm" readOnly value="" style={{ ...inputStyle, opacity: 0, height: 1 }} />
        </div> : <>
          <input ref={inputRef} data-testid="spaces-manager-search" value={query} aria-label={switchOnly ? 'Search Spaces' : 'Search spaces or workspaces'}
            placeholder={switchOnly ? 'Search Spaces…' : 'Search spaces or workspaces…'} onChange={event => { setQuery(event.target.value); setHeldId(null); setCursor(0) }} style={inputStyle} />
          <div role="listbox" style={{ flex: switchOnly ? '0 1 auto' : 1, minHeight: 0, overflow: 'auto' }}>
            {switchOnly && filtered.length === 0 && <div style={{ color: 'var(--text-3)', padding: '2px 6px' }}>No matching Spaces</div>}
            {filtered.map((row, position) => (
              <div key={row.id} ref={position === index ? selectedRowRef : undefined} role="option" aria-selected={position === index} data-testid={`spaces-manager-row:${row.id}`}
                onMouseDown={event => { if (event.button === 0) { event.preventDefault(); activate(row) } }}
                style={{ padding: '1px 6px', cursor: 'pointer', whiteSpace: 'pre', overflow: 'hidden', textOverflow: 'ellipsis', borderRadius: 3,
                  background: position === index ? 'var(--surface-3)' : 'transparent', color: row.workspace ? 'var(--text)' : 'var(--cyan)' }}>
                {switchOnly && row.id === spaces.activeSpace?.id ? '✓ ' : ''}{`${row.label} · ${row.space.cwd}`}
              </div>
            ))}
          </div>
        </>}
        {error || spaces.warning ? <div role="alert" style={{ color: 'var(--red)' }}>{error ?? spaces.warning}</div> : null}
        <div style={{ color: 'var(--text-3)', fontSize: 12 }}>{hint}</div>
      </div>
    </div>
  )
}

/** Ctrl+Shift+S opens the manager; Alt+Shift+←/→ steps through the space's workspaces (Shift+←/→ in the terminal app). */
export function useSpacesShortcuts(spaces: SpacesModel, openManager: (request: SpacesManagerRequest) => void) {
  const latest = useRef({ spaces, openManager })
  latest.current = { spaces, openManager }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { spaces, openManager } = latest.current
      if (event.ctrlKey && event.shiftKey && !event.altKey && event.key.toLowerCase() === 's') { event.preventDefault(); openManager({}); return }
      if (event.altKey && event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        const space = spaces.activeSpace
        if (!space || space.workspaces.length < 2) return
        const at = space.workspaces.findIndex(workspace => workspace.id === spaces.activeWorkspace?.id)
        const next = space.workspaces[(at + (event.key === 'ArrowLeft' ? -1 : 1) + space.workspaces.length) % space.workspaces.length]!
        event.preventDefault()
        spaces.activate(space.id, next.id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
