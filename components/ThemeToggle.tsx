'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { applyTheme, getCurrentTheme, subscribeTheme, themeGroupId, THEME_GROUPS, THEME_META, THEMES, type Theme } from '@/lib/themes'

function GroupTabs({ label, tabs, onChoose }: { label: string; tabs: Array<{ id: string; label: string; chosen: boolean }>; onChoose: (id: string) => void }) {
  return (
    <div role="tablist" aria-label={label} style={{ display: 'flex', gap: 2, padding: '2px 6px 6px', borderBottom: '1px solid var(--border)' }}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.chosen}
          onClick={() => {
            if (!tab.chosen) onChoose(tab.id)
          }}
          style={{
            padding: '4px 8px',
            border: 0,
            borderRadius: 5,
            background: tab.chosen ? 'var(--surface-3)' : 'transparent',
            color: tab.chosen ? 'var(--text)' : 'var(--text-2)',
            cursor: 'pointer',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            whiteSpace: 'nowrap',
          }}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

export default function ThemeToggle() {
  const theme = useSyncExternalStore<Theme>(subscribeTheme, getCurrentTheme, () => 'dark')
  const [open, setOpen] = useState(false)
  const [groupId, setGroupId] = useState('dark')
  const [hovered, setHovered] = useState<Theme | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const selectedThemeRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    function handleOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [open])

  useEffect(() => {
    if (!open) return
    requestAnimationFrame(() => {
      selectedThemeRef.current?.scrollIntoView({ block: 'center' })
    })
  }, [open, theme, groupId])

  function select(t: Theme) {
    applyTheme(t)
    setOpen(false)
  }

  // The pack behind the chosen category can be turned off while the menu is open.
  const group = THEME_GROUPS.find(({ id }) => id === groupId) ?? THEME_GROUPS[0]
  // A pack is one category. Choosing it opens the half that suits the theme in use.
  const categories = THEME_GROUPS.filter(
    ({ pack, category }) =>
      !pack || category === (THEME_META[theme]?.category ?? 'dark') || !THEME_GROUPS.some((other) => other.pack === pack && other.category !== category),
  )
  // A saved theme whose plugin is off or not yet loaded has no entry; show the default's.
  const meta = THEME_META[theme] ?? THEME_META.dark

  return (
    <div ref={ref} style={{ position: 'relative', flex: '0 0 auto' }}>
      <Button
        onClick={() => {
          setGroupId(themeGroupId(theme))
          setOpen((v) => !v)
        }}
        aria-label={`Theme: ${meta.label}`}
        aria-expanded={open}
        aria-haspopup="listbox"
        title={`Theme: ${meta.label}`}
        variant="outline"
        size="sm"
        className="brumby-hover-control shadow-none"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 26,
          height: 26,
          background: open ? 'var(--surface-3)' : 'transparent',
          border: '1px solid transparent',
          borderRadius: 6,
          color: 'var(--text-2)',
          cursor: 'pointer',
          padding: '0 4px',
          fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
          fontSize: 12,
          transition: 'background 0.14s ease, border-color 0.14s ease',
          whiteSpace: 'nowrap',
          minWidth: 0,
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = 'var(--surface-3)'
        }}
        onMouseLeave={(e) => {
          if (!open) e.currentTarget.style.background = 'transparent'
        }}
      >
        <span aria-hidden="true" style={{ fontSize: 13, lineHeight: 1 }}>
          {meta.icon}
        </span>
      </Button>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            width: 240,
            background: 'var(--surface-2)',
            border: '1px solid var(--border-2)',
            borderRadius: 7,
            boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
            zIndex: 100,
            padding: '4px 0',
          }}
        >
          <GroupTabs
            label="Theme category"
            tabs={categories.map(({ id, pack, label }) => ({ id, label: pack ?? label, chosen: pack ? pack === group.pack : id === group.id }))}
            onChoose={setGroupId}
          />
          {group.pack ? (
            <GroupTabs
              label={`${group.pack} themes`}
              tabs={THEME_GROUPS.filter(({ pack }) => pack === group.pack).map(({ id, category }) => ({
                id,
                label: category === 'light' ? 'Light' : 'Dark',
                chosen: id === group.id,
              }))}
              onChoose={setGroupId}
            />
          ) : null}
          <div role="listbox" aria-label={`${group.label} themes`} style={{ maxHeight: 320, overflowY: 'auto', paddingTop: 4 }}>
            {group.themes.map((t) => {
              const m = THEME_META[t]
              const isActive = t === theme
              const isHov = hovered === t
              return (
                <div
                  key={t}
                  ref={isActive ? selectedThemeRef : undefined}
                  role="option"
                  aria-selected={isActive}
                  onClick={() => select(t)}
                  onMouseEnter={() => setHovered(t)}
                  onMouseLeave={() => setHovered(null)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 9,
                    padding: '6px 14px',
                    cursor: 'pointer',
                    background: isActive ? 'color-mix(in srgb, var(--violet) 14%, var(--surface-3))' : isHov ? 'var(--surface-3)' : 'transparent',
                    transition: 'background 0.1s ease, color 0.1s ease',
                  }}
                >
                  <span style={{ fontSize: 13, lineHeight: 1, width: 16, textAlign: 'center' }}>{m.icon}</span>
                  <span
                    style={{
                      fontFamily: "'IBM Plex Mono', monospace",
                      fontSize: 11,
                      color: isActive ? 'var(--violet)' : isHov ? 'var(--text)' : 'var(--text-2)',
                      flex: 1,
                    }}
                  >
                    {m.label}
                  </span>
                  {isActive && <span style={{ color: 'var(--violet)', fontSize: 10 }}>✓</span>}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
