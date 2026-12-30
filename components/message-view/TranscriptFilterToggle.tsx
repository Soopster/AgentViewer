'use client'
import { Search } from 'lucide-react'

// Opens the transcript search and filters. While one is on they stay open, so a
// shortened transcript is never shown without saying why.
export function TranscriptFilterToggle({ open, active, onToggle }: { open: boolean; active: boolean; onToggle: () => void }) {
  const label = active ? 'Transcript filters are on' : open ? 'Hide transcript search and filters' : 'Search and filter this transcript'
  return (
    <button
      type="button"
      className="brumby-tab-row-filter brumby-hover-control"
      data-active={active || undefined}
      aria-label={label}
      title={label}
      aria-expanded={open || active}
      disabled={active}
      onClick={onToggle}
    >
      <Search size={14} aria-hidden="true" />
    </button>
  )
}
