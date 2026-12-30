'use client'

import { useState, type ReactNode } from 'react'
import type { BeadActivity } from '@/lib/beads/activity'

/** A call that worked the Beads board, summarised; the native card stays one click away. */
export function BeadsActivityCard({ activities, children }: { activities: readonly BeadActivity[]; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div data-beads-activity style={{ border: '1px solid #38bdf855', borderRadius: 8, padding: '6px 10px', background: 'var(--surface)', fontSize: 12.5 }}>
      {activities.map((item, at) => (
        <div key={at} style={{ display: 'flex', gap: 8, alignItems: 'baseline', color: 'var(--text)' }}>
          <span aria-hidden style={{ color: item.failed ? '#f87171' : '#38bdf8' }}>
            ◈
          </span>
          <b style={{ fontWeight: 600, color: item.failed ? '#f87171' : undefined }}>{item.verb}</b>
          {item.id ? <code style={{ fontSize: 11 }}>{item.id}</code> : null}
          {item.detail && item.detail !== item.id ? (
            <span style={{ color: 'var(--text-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.detail}</span>
          ) : null}
        </div>
      ))}
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ fontSize: 11, color: 'var(--text-2)' }}>
        {open ? '▾' : '▸'} command &amp; output
      </button>
      {open ? <div>{children}</div> : null}
    </div>
  )
}
