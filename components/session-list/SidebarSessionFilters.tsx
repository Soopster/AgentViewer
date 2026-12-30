'use client'
import { ChevronDown } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/** A borderless menu sized to its value: the TUI rail's "This project ▾". */
export function QuietSelect({ ref, className, ...props }: ComponentProps<'select'>) {
  return (
    <span className="relative flex min-w-0 items-center">
      <select
        ref={ref}
        {...props}
        className={cn(
          'brumby-hover-control h-6 max-w-full min-w-0 cursor-pointer appearance-none truncate rounded bg-transparent pr-4 pl-1 text-xs text-[var(--text-2)] outline-none [field-sizing:content] focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50',
          className,
        )}
      />
      <ChevronDown size={11} aria-hidden="true" className="pointer-events-none absolute right-0.5 text-[var(--text-3)]" />
    </span>
  )
}

// Scratch and settled visibility are shared with the TUI through tui.json.
const label = { fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 11, color: 'var(--text-3)' } as const
const checkboxLabel = 'flex cursor-pointer items-center gap-1 whitespace-nowrap'

export function SidebarSessionFilters({
  hideScratch,
  onHideScratch,
  showSettled,
  onShowSettled,
  hiddenScratch,
  hiddenSettled,
  compact,
  onCompact,
}: {
  hideScratch: boolean
  onHideScratch: (value: boolean) => void
  showSettled: boolean
  onShowSettled: (value: boolean) => void
  hiddenScratch: number
  hiddenSettled: number
  /** One-row entries (the TUI's outside comfortable density). */
  compact: boolean
  onCompact?: (value: boolean) => void
}) {
  const hidden = [hiddenScratch ? `${hiddenScratch} scratch` : '', hiddenSettled ? `${hiddenSettled} settled` : ''].filter(Boolean).join(' · ')
  return (
    <div data-testid="sidebar-session-filters" className="grid gap-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-0.5">
        <label
          style={label}
          className={checkboxLabel}
          title="Hide throwaway probe sessions (a bare hi, reply-with-one-word prompts). Named, pinned or live sessions stay."
        >
          <input type="checkbox" checked={hideScratch} onChange={(event) => onHideScratch(event.target.checked)} /> Hide scratch
        </label>
        <label style={label} className={checkboxLabel} title="Show settled sessions in the list (a search always finds them).">
          <input type="checkbox" checked={showSettled} onChange={(event) => onShowSettled(event.target.checked)} /> Show settled
        </label>
        {onCompact && (
          <label style={label} className={checkboxLabel} title="One line per session: title and age.">
            <input type="checkbox" checked={compact} onChange={(event) => onCompact(event.target.checked)} /> Compact
          </label>
        )}
      </div>
      {hidden ? <div style={label}>{hidden} hidden</div> : null}
    </div>
  )
}
