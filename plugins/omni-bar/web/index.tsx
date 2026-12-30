'use client'

// Web entry for the Omni bar: the same row the TUI draws above its workspace —
// project and branch, the selected session and what it is doing, shortcuts,
// who is running and who needs you — from the same model, over the Web's
// `shell-overview` service. And its actions list, as an overlay.
import { startPoll } from '@/lib/web/poll'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { PLUGIN_API_VERSION, type PluginViewModule, type PluginWidgetModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps, WebPluginWidget, WebPluginWidgetProps } from '@/components/shell/pluginTypes'
import type { GitSummary } from '@/lib/gitProvider'
import { availableActions, orderWaiting, READING_MIN_COLUMNS, overviewSegments, runOmniAction } from '../model'
import { useOmniLive, useStopArm } from '../useOmniLive'
import { gitActions } from '../gitActions'
import {
  isPinned,
  isPinnedId,
  mergeVisibleLayout,
  moveLayoutItem,
  OMNI_BACKGROUND_FILLS,
  omniGlyph,
  omniItemLabel,
  togglePin,
  toggleLayoutItem,
  useOmniLayout,
  useOmniLayoutProfile,
  visibleLayout,
  type OmniAppearance,
  type OmniLayout,
} from '../layout'
import { omniLayoutStore } from './storage'
import { OmniSearchOverlay, OmniSearchBox } from './search'
import { useSessionTrail } from '../useSessionTrail'

/** The model budgets shortcuts against the actual reader width, in characters. */
function useColumns(bar: RefObject<HTMLElement | null>, visible: boolean): number {
  const [columns, setColumns] = useState(160)
  useEffect(() => {
    const node = bar.current
    if (!visible || !node) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setColumns(Math.floor(entry.contentRect.width / 7.5))
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [bar, visible])
  return columns
}

const OMNI_BACKGROUND_COLORS: Record<OmniAppearance['fill'], string> = {
  default: 'var(--surface-2)',
  surface: 'var(--surface)',
  blend: 'color-mix(in srgb, var(--surface), var(--bg))',
  bg: 'var(--bg)',
  raised: 'color-mix(in srgb, var(--surface-2) 60%, var(--surface))',
  tinted: 'color-mix(in srgb, var(--cyan) 10%, var(--bg))',
  deep: 'light-dark(color-mix(in srgb, black 6%, var(--bg)), color-mix(in srgb, black 30%, var(--bg)))',
}

function OmniBar({ services }: WebPluginWidgetProps) {
  const overview = services?.['shell-overview']
  const { items: layout, appearance } = useOmniLayoutProfile(omniLayoutStore, overview?.snapshot.spaces?.id)
  const stopArm = useStopArm(overview?.snapshot.sessionKey ?? null, overview?.snapshot.running ?? false)
  const cwd = overview?.snapshot.cwd ?? ''
  const watchGit = overview?.watchGit
  const bar = useRef<HTMLElement>(null)
  const columns = useColumns(bar, Boolean(overview))
  const [git, setGit] = useState<{ cwd: string; summary: GitSummary | null } | null>(null)
  useEffect(() => {
    if (!cwd || !watchGit) return
    return watchGit(cwd, (summary) => {
      setGit((previous) => (previous?.cwd === cwd && JSON.stringify(previous.summary) === JSON.stringify(summary) ? previous : { cwd, summary }))
    })
  }, [cwd, watchGit])
  // A running turn's clock ticks once a second, and only while it runs.
  const [now, setNow] = useState(() => Date.now())
  const running = overview?.snapshot.running ?? false
  const startedAt = overview?.snapshot.startedAt ?? null
  useEffect(() => {
    if (!running || startedAt === null) return undefined
    return startPoll(() => setNow(Date.now()), 1000)
  }, [running, startedAt])
  const history = useSessionTrail(overview, layout)
  const live = useOmniLive(overview, layout, columns >= READING_MIN_COLUMNS)
  if (!overview) return null
  const segments = overviewSegments(
    overview.snapshot,
    git?.cwd === cwd ? git.summary : null,
    columns,
    now,
    overview.commands?.ids,
    layout,
    omniGlyph,
    history,
    { ...live, stop: overview.stop && overview.snapshot.running ? (stopArm.armed ? 'armed' : 'ready') : undefined },
  )
  return (
    <nav
      ref={bar}
      id="omni-bar"
      aria-label="Omni bar"
      title="Right-click to customize"
      onContextMenu={(event) => {
        event.preventDefault()
        if (overview.commands?.ids.includes('omni-bar-settings')) overview.commands.run('omni-bar-settings')
      }}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 2,
        height: 28,
        padding: '0 8px',
        background: OMNI_BACKGROUND_COLORS[appearance.fill],
        borderBottom: appearance.border === false ? 'none' : '1px solid var(--border)',
        fontSize: 12,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
      }}
    >
      {segments.map((segment) => {
        if (segment.action === 'search') return <OmniSearchBox key="search" overview={overview} />
        const context = segment.action === 'repository' || segment.action === 'session'
        const tone =
          segment.tone === 'bad'
            ? 'var(--red)'
            : segment.tone === 'warn'
              ? 'var(--amber, #d29922)'
              : segment.tone === 'good'
                ? 'var(--green)'
                : segment.action === 'attention' && overview.snapshot.attentionCount
                  ? 'var(--amber, #d29922)'
                  : segment.action === 'commands'
                    ? 'var(--cyan, #39c5cf)'
                    : context
                      ? 'var(--text)'
                      : 'var(--text-2)'
        return (
          <button
            key={segment.action}
            type="button"
            data-omni-segment={segment.action}
            disabled={segment.disabled}
            aria-label={
              segment.action === 'back'
                ? 'Back to the previous session'
                : segment.action === 'forward'
                  ? 'Forward to the next session'
                  : segment.action === 'spaces'
                    ? 'Switch Space'
                    : segment.action === 'waiting'
                      ? 'List sessions that need you'
                      : segment.action === 'omni-bar-git'
                        ? 'Git actions'
                        : segment.action === 'stop'
                          ? stopArm.armed
                            ? 'Click again to stop'
                            : 'Stop the running turn'
                          : undefined
            }
            onClick={() => {
              if (segment.action === 'stop') stopArm.press(() => runOmniAction(overview, 'stop'))
              else runOmniAction(overview, segment.action)
            }}
            title={
              segment.action === 'spaces'
                ? [overview.snapshot.spaces?.name, overview.snapshot.spaces?.workspace].filter(Boolean).join(' / ') || 'Spaces and workspaces'
                : context
                  ? segment.text
                  : segment.title
            }
            className="brumby-hover-control"
            style={{
              flex: context ? '1 1 0' : '0 0 auto',
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              textAlign: 'left',
              border: 'none',
              background: 'transparent',
              color: tone,
              padding: '3px 8px',
              borderRadius: 4,
              opacity: segment.disabled ? 0.4 : 1,
              fontSize: 12,
            }}
          >
            {segment.text}
          </button>
        )
      })}
    </nav>
  )
}

function OmniActions({ services, close }: WebPluginViewProps) {
  const overview = services['shell-overview']
  const actions = overview ? availableActions(overview) : []
  const [cursor, setCursor] = useState(0)
  const selected = Math.min(cursor, Math.max(0, actions.length - 1))
  const activate = (index: number) => {
    const action = actions[index]
    if (overview && action) {
      close()
      runOmniAction(overview, action.id)
    }
  }
  // The keypress that opened this overlay (Enter in the palette) is still on its way to the window
  // when the listener attaches; a key that began before the overlay existed is not for it.
  const openedAt = useRef(typeof performance === 'undefined' ? 0 : performance.now())
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.timeStamp < openedAt.current) return
      if (event.key === 'Escape') close()
      else if (event.key === 'ArrowDown') {
        event.preventDefault()
        setCursor((selected + 1) % Math.max(1, actions.length))
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setCursor((selected + actions.length - 1) % Math.max(1, actions.length))
      } else if (event.key === 'Enter') {
        event.preventDefault()
        activate(selected)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  return (
    <div
      role="dialog"
      aria-label="Omni bar actions"
      onClick={close}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '14vh',
        background: 'rgba(0,0,0,0.35)',
      }}
    >
      <div
        data-plugin-view="omni-bar-actions"
        onClick={(event) => event.stopPropagation()}
        style={{
          width: 'min(440px, calc(100vw - 32px))',
          background: 'var(--surface)',
          border: '1px solid var(--border-2)',
          borderRadius: 10,
          overflow: 'hidden',
          boxShadow: '0 16px 48px var(--shadow, rgba(0,0,0,0.3))',
        }}
      >
        <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border)', fontWeight: 600, fontSize: 13 }}>Omni bar actions</div>
        {actions.map((action, index) => (
          <button
            key={action.id}
            type="button"
            data-omni-action={action.id}
            onMouseEnter={() => setCursor(index)}
            onClick={() => activate(index)}
            style={{
              display: 'block',
              width: '100%',
              textAlign: 'left',
              padding: '7px 12px',
              border: 'none',
              background: index === selected ? 'var(--surface-3)' : 'transparent',
              color: index === selected ? 'var(--cyan, #39c5cf)' : 'var(--text)',
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            {index === selected ? '› ' : '  '}
            {overview?.barItems?.find((item) => `bar:${item.key}` === action.id)?.glyph ?? omniGlyph(action.id)} {action.label}
          </button>
        ))}
        <div style={{ padding: '6px 12px', borderTop: '1px solid var(--border)', color: 'var(--text-3)', fontSize: 11 }}>
          ↑↓ select · Enter open · Esc close
        </div>
      </div>
    </div>
  )
}

function OmniWaiting({ services, close }: WebPluginViewProps) {
  const overview = services['shell-overview']
  const waiting = orderWaiting(overview?.snapshot.waiting ?? [])
  const rows = [
    ...waiting.map((entry) => ({ key: entry.key, text: [entry.title, entry.detail].filter(Boolean).join(' · ') })),
    { key: '', text: 'Open attention inbox' },
  ]
  const [cursor, setCursor] = useState(0)
  const selected = Math.min(cursor, rows.length - 1)
  const activate = (index: number) => {
    const row = rows[index]
    if (!overview || !row) return
    close()
    if (row.key) overview.openWaiting?.(row.key)
    else overview.run('attention')
  }
  const openedAt = useRef(typeof performance === 'undefined' ? 0 : performance.now())
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.timeStamp < openedAt.current) return
      if (event.key === 'Escape') close()
      else if (event.key === 'ArrowDown') {
        event.preventDefault()
        setCursor((selected + 1) % rows.length)
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setCursor((selected + rows.length - 1) % rows.length)
      } else if (event.key === 'Enter') {
        event.preventDefault()
        activate(selected)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  return (
    <div
      role="dialog"
      aria-label="Sessions that need you"
      onClick={close}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '14vh',
        background: 'rgba(0,0,0,0.35)',
      }}
    >
      <div
        data-plugin-view="omni-bar-waiting"
        onClick={(event) => event.stopPropagation()}
        style={{
          width: 'min(560px, calc(100vw - 32px))',
          maxHeight: '70vh',
          overflowY: 'auto',
          background: 'var(--surface)',
          border: '1px solid var(--border-2)',
          borderRadius: 10,
          boxShadow: '0 16px 48px var(--shadow, rgba(0,0,0,0.3))',
        }}
      >
        <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border)', fontWeight: 600, fontSize: 13 }}>Sessions that need you</div>
        {rows.map((row, index) => (
          <button
            key={row.key || 'inbox'}
            type="button"
            data-omni-waiting={row.key || 'inbox'}
            onMouseEnter={() => setCursor(index)}
            onClick={() => activate(index)}
            style={{
              display: 'block',
              width: '100%',
              textAlign: 'left',
              padding: '7px 12px',
              border: 'none',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              background: index === selected ? 'var(--surface-3)' : 'transparent',
              color: index === selected ? 'var(--cyan, #39c5cf)' : row.key ? 'var(--text)' : 'var(--text-2)',
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            {row.text}
          </button>
        ))}
        <div style={{ padding: '6px 12px', borderTop: '1px solid var(--border)', color: 'var(--text-3)', fontSize: 11 }}>
          ↑↓ select · Enter open · Esc close
        </div>
      </div>
    </div>
  )
}

const backdrop = {
  position: 'fixed',
  inset: 0,
  zIndex: 60,
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'center',
  paddingTop: '10vh',
  background: 'rgba(0,0,0,0.35)',
} as const
const panel = {
  background: 'var(--surface)',
  border: '1px solid var(--border-2)',
  borderRadius: 10,
  overflow: 'hidden',
  boxShadow: '0 16px 48px var(--shadow, rgba(0,0,0,0.3))',
} as const
const rowStyle = (selected: boolean) =>
  ({
    display: 'block',
    width: '100%',
    textAlign: 'left',
    padding: '7px 12px',
    border: 'none',
    background: selected ? 'var(--surface-3)' : 'transparent',
    color: selected ? 'var(--cyan, #39c5cf)' : 'var(--text)',
    cursor: 'pointer',
    fontSize: 13,
  }) as const

function OmniGit({ services, close }: WebPluginViewProps) {
  const overview = services['shell-overview']
  const [git, setGit] = useState<GitSummary | null>(null)
  const cwd = overview?.snapshot.cwd ?? ''
  const readGit = overview?.readGit
  useEffect(() => {
    let live = true
    if (cwd)
      void readGit?.(cwd).then(
        (summary) => {
          if (live) setGit(summary)
        },
        () => {},
      )
    return () => {
      live = false
    }
  }, [cwd, readGit])
  const rows = overview ? gitActions(overview, git) : []
  const [cursor, setCursor] = useState(0)
  const selected = Math.max(0, Math.min(cursor, rows.length - 1))
  const activate = (index: number) => {
    const row = rows[index]
    if (row) {
      close()
      row.run()
    }
  }
  const openedAt = useRef(typeof performance === 'undefined' ? 0 : performance.now())
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.timeStamp < openedAt.current) return
      if (event.key === 'Escape') close()
      else if (event.key === 'ArrowDown') {
        event.preventDefault()
        setCursor((selected + 1) % Math.max(1, rows.length))
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setCursor((selected + rows.length - 1) % Math.max(1, rows.length))
      } else if (event.key === 'Enter') {
        event.preventDefault()
        activate(selected)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  return (
    <div role="dialog" aria-label="Git actions" onClick={close} style={backdrop}>
      <div data-plugin-view="omni-bar-git" onClick={(event) => event.stopPropagation()} style={{ ...panel, width: 'min(520px, calc(100vw - 32px))' }}>
        <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border)', fontWeight: 600, fontSize: 13 }}>Git actions</div>
        {rows.map((row, index) => (
          <button
            key={row.id}
            type="button"
            data-omni-git={row.id}
            onMouseEnter={() => setCursor(index)}
            onClick={() => activate(index)}
            style={rowStyle(index === selected)}
          >
            {row.label}
          </button>
        ))}
        <div style={{ padding: '6px 12px', borderTop: '1px solid var(--border)', color: 'var(--text-3)', fontSize: 11 }}>
          ↑↓ select · Enter open · Esc close
        </div>
      </div>
    </div>
  )
}

function OmniPin({ services, close }: WebPluginViewProps) {
  const overview = services['shell-overview']
  const scope = overview?.snapshot.spaces?.id
  const layout = useOmniLayout(omniLayoutStore, scope)
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  // After the keypress that opened the picker has finished.
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const rows = [...(overview?.commands?.list?.() ?? [])]
    .filter((command) => words.every((word) => `${command.label} ${command.id}`.toLowerCase().includes(word)))
    .sort((a, b) => Number(!isPinned(layout, a.id)) - Number(!isPinned(layout, b.id)) || a.label.localeCompare(b.label))
  return (
    <div
      role="dialog"
      aria-label="Pin a command"
      onClick={close}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close()
      }}
      style={backdrop}
    >
      <div data-plugin-view="omni-bar-pin" onClick={(event) => event.stopPropagation()} style={{ ...panel, width: 'min(480px, calc(100vw - 32px))' }}>
        <input
          ref={input}
          aria-label="Filter commands"
          placeholder="Type a command name"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          style={{
            width: '100%',
            padding: '8px 12px',
            border: 'none',
            borderBottom: '1px solid var(--border)',
            background: 'var(--bg)',
            color: 'var(--text)',
            fontSize: 13,
            outline: 'none',
          }}
        />
        <div style={{ maxHeight: '50vh', overflowY: 'auto' }}>
          {rows.length === 0 ? (
            <div style={{ padding: '8px 12px', fontSize: 12, color: 'var(--text-2)' }}>No commands match</div>
          ) : (
            rows.map((row) => (
              <label
                key={row.id}
                data-omni-pin={row.id}
                className="brumby-hover-control"
                style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '5px 12px', fontSize: 13, cursor: 'pointer' }}
              >
                <input type="checkbox" checked={isPinned(layout, row.id)} onChange={() => omniLayoutStore.set(togglePin(layout, row.id), scope)} />
                {row.label}
              </label>
            ))
          )}
        </div>
        <div style={{ padding: '6px 12px', borderTop: '1px solid var(--border)', color: 'var(--text-3)', fontSize: 11 }}>Check to pin · Esc closes</div>
      </div>
    </div>
  )
}

function OmniSettings({ services, close }: WebPluginViewProps) {
  const overview = services['shell-overview']
  const spaceId = overview?.snapshot.spaces?.id
  const { items: stored, appearance } = useOmniLayoutProfile(omniLayoutStore, spaceId)
  const own = spaceId ? omniLayoutStore.hasOwn(spaceId) : false
  const offered = overview?.barItems ?? []
  const layout = visibleLayout(stored, offered)
  const commands = overview?.commands?.list?.() ?? []
  const save = (next: OmniLayout) => omniLayoutStore.set(mergeVisibleLayout(stored, next, offered), spaceId)
  const glyphOf = (id: string) => offered.find((item) => item.key === id)?.glyph ?? omniGlyph(id)
  const done = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const opener = document.activeElement
    done.current?.focus()
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])
  const small = {
    border: '1px solid var(--border)',
    background: 'transparent',
    color: 'var(--text)',
    borderRadius: 4,
    padding: '1px 7px',
    cursor: 'pointer',
    fontSize: 12,
  } as const
  return (
    <div
      role="dialog"
      aria-label="Customize omni bar"
      onClick={close}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '10vh',
        background: 'rgba(0,0,0,0.35)',
      }}
    >
      <div
        data-plugin-view="omni-bar-settings"
        onClick={(event) => event.stopPropagation()}
        style={{
          width: 'min(460px, calc(100vw - 32px))',
          background: 'var(--surface)',
          border: '1px solid var(--border-2)',
          borderRadius: 10,
          overflow: 'hidden',
          boxShadow: '0 16px 48px var(--shadow, rgba(0,0,0,0.3))',
        }}
      >
        <div
          style={{
            padding: '8px 12px',
            borderBottom: '1px solid var(--border)',
            fontWeight: 600,
            fontSize: 13,
            display: 'flex',
            justifyContent: 'space-between',
          }}
        >
          Customize omni bar
          {overview?.commands?.ids.includes('omni-bar-pin') && (
            <button
              type="button"
              data-omni-pin-open
              onClick={() => {
                close()
                overview.commands!.run('omni-bar-pin')
              }}
              style={{ ...small, marginLeft: 'auto', marginRight: 6 }}
            >
              Pin a command…
            </button>
          )}
          <button type="button" onClick={() => omniLayoutStore.reset(spaceId)} style={small}>
            Reset
          </button>
        </div>
        <label
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 12px', fontSize: 13, color: 'var(--text-2)' }}
        >
          Background fill
          <select
            value={appearance.fill}
            onChange={(event) => {
              const fill = OMNI_BACKGROUND_FILLS.find((option) => option.value === event.target.value)
              if (fill) omniLayoutStore.setAppearance({ fill: fill.value }, spaceId)
            }}
            style={{ ...small, background: 'var(--surface-2)' }}
          >
            {OMNI_BACKGROUND_FILLS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', fontSize: 13, color: 'var(--text-2)' }}>
          <input
            type="checkbox"
            checked={appearance.border ?? true}
            onChange={(event) => omniLayoutStore.setAppearance({ border: event.target.checked }, spaceId)}
          />
          Bottom border
        </label>
        {spaceId && (
          <label
            style={{
              display: 'flex',
              gap: 8,
              alignItems: 'center',
              padding: '6px 12px',
              fontSize: 13,
              borderBottom: '1px solid var(--border)',
              cursor: 'pointer',
            }}
          >
            <input type="checkbox" data-omni-own-layout checked={own} onChange={() => omniLayoutStore.setOwn(spaceId, !own)} />
            This Space has its own layout
          </label>
        )}
        <div style={{ maxHeight: '60vh', overflowY: 'auto' }}>
          {layout.map((item, index) => (
            <div
              key={item.id}
              data-omni-item={item.id}
              className="brumby-hover-control"
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 12px', opacity: item.enabled ? 1 : 0.55 }}
            >
              <label style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={item.enabled} onChange={() => save(toggleLayoutItem(layout, index))} />
                {isPinnedId(item.id) ? omniGlyph('omni-bar-pin') : glyphOf(item.id)} {omniItemLabel(item.id, offered, commands)}
              </label>
              {isPinnedId(item.id) && (
                <button
                  type="button"
                  aria-label={`Unpin ${omniItemLabel(item.id, offered, commands)}`}
                  onClick={() => save(layout.filter((other) => other.id !== item.id))}
                  style={small}
                >
                  ×
                </button>
              )}
              <button
                type="button"
                aria-label={`Move ${omniItemLabel(item.id, offered, commands)} earlier`}
                disabled={index === 0}
                onClick={() => save(moveLayoutItem(layout, index, -1))}
                style={small}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`Move ${omniItemLabel(item.id, offered, commands)} later`}
                disabled={index === layout.length - 1}
                onClick={() => save(moveLayoutItem(layout, index, 1))}
                style={small}
              >
                ↓
              </button>
            </div>
          ))}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '6px 12px',
            borderTop: '1px solid var(--border)',
            color: 'var(--text-3)',
            fontSize: 11,
          }}
        >
          <span>Commands… is always shown, last. Esc closes.</span>
          <button type="button" ref={done} onClick={close} style={small}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

export const widgets: PluginWidgetModule<WebPluginWidget> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'omni-bar', widgets: { overview: OmniBar } }
export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'omni-bar',
  views: {
    'omni-bar-actions': OmniActions,
    'omni-bar-settings': OmniSettings,
    'omni-bar-search': OmniSearchOverlay,
    'omni-bar-waiting': OmniWaiting,
    'omni-bar-git': OmniGit,
    'omni-bar-pin': OmniPin,
  },
}
