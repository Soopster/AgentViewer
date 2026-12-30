'use client'

// The bar's inline search: the box in the row is the input, with results under it.
// The palette's "Search sessions by title" opens the same field as an overlay.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Search } from 'lucide-react'
import type { PluginShellOverview } from '@/lib/plugins/shellOverview'
import type { WebPluginViewProps } from '@/components/shell/pluginTypes'
import { sessionTrail } from '../navigation'
import { SEARCH_LIST_LIMIT, SEARCH_PLACEHOLDER, type OmniSearchRow } from '../search'
import { useOmniSearch } from '../useOmniSearch'

type FieldProps = { overview: PluginShellOverview; onDone: () => void }

function SearchField({ overview, onDone }: FieldProps) {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useSyncExternalStore(sessionTrail.subscribe, sessionTrail.version, sessionTrail.version)
  // The list is portalled: the bar clips its overflow.
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  useEffect(() => {
    const measure = () => setAnchor(input.current?.getBoundingClientRect() ?? null)
    // After the keypress or click that opened the field has finished.
    const frame = requestAnimationFrame(() => {
      input.current?.focus()
      measure()
    })
    window.addEventListener('resize', measure)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', measure)
    }
  }, [])
  const { rows, empty } = useOmniSearch(overview, query, SEARCH_LIST_LIMIT)
  const list = useRef<HTMLDivElement>(null)
  const selected = Math.max(0, Math.min(cursor, rows.length - 1))
  // Arrow keys move past the visible rows, so the list follows the cursor.
  useEffect(() => {
    list.current?.querySelector(`[data-index="${selected}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  const open = (row: OmniSearchRow) => {
    onDone()
    row.run()
  }
  return (
    <>
      <input
        ref={input}
        role="combobox"
        aria-expanded
        aria-controls="omni-search-results"
        aria-label="Search"
        placeholder={SEARCH_PLACEHOLDER}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setCursor(0)
        }}
        onBlur={onDone}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          event.stopPropagation()
          if (event.key === 'Escape') {
            event.preventDefault()
            onDone()
          } else if (event.key === 'ArrowDown') {
            event.preventDefault()
            setCursor(rows.length ? (selected + 1) % rows.length : 0)
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            setCursor(rows.length ? (selected + rows.length - 1) % rows.length : 0)
          } else if (event.key === 'Enter') {
            event.preventDefault()
            const row = rows[selected]
            if (row) open(row)
          }
        }}
        style={{
          width: '100%',
          minWidth: 0,
          height: 22,
          padding: '0 8px',
          border: '1px solid var(--border-2)',
          borderRadius: 6,
          background: 'var(--bg)',
          color: 'var(--text)',
          fontSize: 12,
          outline: 'none',
        }}
      />
      {anchor &&
        createPortal(
          <div
            ref={list}
            id="omni-search-results"
            role="listbox"
            className="brumby-omni-search-results"
            style={{
              position: 'fixed',
              top: anchor.bottom + 4,
              left: anchor.left,
              width: Math.max(anchor.width, Math.min(420, window.innerWidth - anchor.left - 8)),
              maxHeight: '60vh',
              overflowY: 'auto',
              zIndex: 80,
              background: 'var(--surface)',
              border: '1px solid var(--border-2)',
              borderRadius: 8,
              boxShadow: '0 16px 48px var(--shadow, rgba(0,0,0,0.3))',
            }}
          >
            {rows.length === 0 ? (
              <div style={{ padding: '8px 12px', fontSize: 12, color: 'var(--text-2)' }}>{empty}</div>
            ) : (
              rows.map((row, index) => (
                <button
                  key={row.key}
                  data-index={index}
                  type="button"
                  role="option"
                  aria-selected={index === selected}
                  onMouseEnter={() => setCursor(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => open(row)}
                  style={{
                    display: 'flex',
                    gap: 12,
                    justifyContent: 'space-between',
                    width: '100%',
                    textAlign: 'left',
                    padding: '6px 12px',
                    border: 'none',
                    background: index === selected ? 'var(--surface-3)' : 'transparent',
                    color: 'var(--text)',
                    cursor: 'pointer',
                    fontSize: 12,
                  }}
                >
                  <span style={{ flexShrink: 0, maxWidth: '60%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.title}</span>
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-2)' }}>{row.detail}</span>
                </button>
              ))
            )}
          </div>,
          document.body,
        )}
    </>
  )
}

export function OmniSearchBox({ overview }: { overview: PluginShellOverview }) {
  const [editing, setEditing] = useState(false)
  return (
    <div data-omni-segment="search" style={{ flex: '1 1 220px', minWidth: 120, maxWidth: 420 }}>
      {editing ? (
        <SearchField overview={overview} onDone={() => setEditing(false)} />
      ) : (
        <button
          type="button"
          title="Search sessions"
          onClick={() => setEditing(true)}
          className="brumby-hover-control"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            width: '100%',
            height: 22,
            textAlign: 'left',
            padding: '0 8px',
            border: '1px solid var(--border)',
            borderRadius: 6,
            background: 'var(--bg)',
            color: 'var(--text-2)',
            fontSize: 12,
          }}
        >
          <Search size={12} aria-hidden="true" />
          Search sessions
        </button>
      )}
    </div>
  )
}

export function OmniSearchOverlay({ services, close }: WebPluginViewProps) {
  const overview = services['shell-overview']
  if (!overview) return null
  return (
    <div
      role="dialog"
      aria-label="Search sessions"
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
      <div data-plugin-view="omni-bar-search" onClick={(event) => event.stopPropagation()} style={{ width: 'min(520px, calc(100vw - 32px))' }}>
        <SearchField overview={overview} onDone={close} />
      </div>
    </div>
  )
}
