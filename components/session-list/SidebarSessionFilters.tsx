'use client'
// Scratch and settled visibility are shared with the TUI through tui.json.
const label = { fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontSize: 11, color: 'var(--text-3)' } as const
const checkboxLabel = 'flex cursor-pointer items-center gap-1 whitespace-nowrap'

export function SidebarSessionFilters({ hideScratch, onHideScratch, showSettled, onShowSettled, hiddenScratch, hiddenSettled, compact, onCompact }: {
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
        <label style={label} className={checkboxLabel} title="Hide throwaway probe sessions (a bare hi, reply-with-one-word prompts). Named, pinned or live sessions stay.">
          <input type="checkbox" checked={hideScratch} onChange={(event) => onHideScratch(event.target.checked)} /> Hide scratch
        </label>
        <label style={label} className={checkboxLabel} title="Show settled sessions in the list (a search always finds them).">
          <input type="checkbox" checked={showSettled} onChange={(event) => onShowSettled(event.target.checked)} /> Show settled
        </label>
        {onCompact && <label style={label} className={checkboxLabel} title="One line per session: title and age.">
          <input type="checkbox" checked={compact} onChange={(event) => onCompact(event.target.checked)} /> Compact
        </label>}
      </div>
      {hidden ? <div style={label}>{hidden} hidden</div> : null}
    </div>
  )
}
