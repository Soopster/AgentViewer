'use client'

import { Bell, Files, LayoutGrid, PanelsTopLeft, Search, Users } from 'lucide-react'
import type { RailSection } from '@/lib/sessionSidebarModel'
import { cn } from '@/lib/utils'

const sections = {
  sessions: { label: 'Sessions', Icon: Files },
  search: { label: 'Search', Icon: Search },
  open: { label: 'Open sessions', Icon: PanelsTopLeft },
  active: { label: 'Needs you · running', Icon: Bell },
  spaces: { label: 'Spaces', Icon: LayoutGrid },
  coordinator: { label: 'Coordinator', Icon: Users },
} satisfies Record<RailSection, { label: string; Icon: typeof Files }>

const order = Object.keys(sections) as RailSection[]

export function SidebarActivityBar({
  section,
  edge,
  showSpaces,
  badges,
  onSelect,
}: {
  section: RailSection
  edge: 'top' | 'bottom'
  showSpaces: boolean
  badges: Partial<Record<RailSection, { count: number; urgent?: boolean }>>
  onSelect: (section: RailSection) => void
}) {
  return (
    <nav
      aria-label="Rail sections"
      data-rail-edge={edge}
      className={cn('flex shrink-0 gap-0.5 border-[var(--border)] px-2 py-1', edge === 'top' ? 'border-b' : 'border-t')}
    >
      {order
        .filter((id) => showSpaces || id !== 'spaces')
        .map((id) => {
          const { label, Icon } = sections[id]
          const badge = badges[id]
          return (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={section === id}
              aria-description={badge?.count ? `${badge.count} sessions` : undefined}
              onClick={() => onSelect(id)}
              className="brumby-hover-control flex h-7 min-w-0 flex-1 items-center justify-center gap-0.5 rounded text-[var(--text-2)] aria-pressed:bg-[var(--surface-3)] aria-pressed:text-[var(--cyan)]"
            >
              <Icon size={14} className="shrink-0" aria-hidden="true" />
              {!!badge?.count && (
                <span aria-hidden="true" className={cn('truncate text-[10px] tabular-nums', badge.urgent ? 'text-[var(--amber)]' : 'text-[var(--cyan)]')}>
                  {badge.count > 99 ? '99+' : badge.count}
                </span>
              )}
            </button>
          )
        })}
    </nav>
  )
}
