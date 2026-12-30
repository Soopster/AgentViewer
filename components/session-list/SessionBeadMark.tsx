'use client'

import { sharedJson, startPoll } from '@/lib/web/poll'
import { useSyncExternalStore } from 'react'
import { beadMarkText, type BeadSessionMark } from '@/lib/beads/markText'
import type { Session } from '@/lib/types'

// One poll shared by every row; it runs only while a row is mounted and the tab is visible.
const POLL_MS = 10_000
let marks = new Map<string, string[]>()
let signature = ''
let stop: (() => void) | null = null
const listeners = new Set<() => void>()

async function refresh(): Promise<boolean | void> {
  try {
    const response = await sharedJson('/api/beads?marks=1', 1000)
    if (!response.ok) return
    const result = (response.body as { result?: BeadSessionMark[] } | null)?.result
    if (!Array.isArray(result)) return
    const text = JSON.stringify(result)
    if (text === signature) return false
    signature = text
    marks = new Map(result.map((mark) => [`${mark.provider}:${mark.sessionId}`, mark.ids]))
    for (const listener of listeners) listener()
  } catch {
    /* the last marks stay */
  }
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  stop ??= startPoll(refresh, POLL_MS, { maxMs: 60_000 })
  return () => {
    listeners.delete(listener)
    if (!listeners.size && stop) {
      stop()
      stop = null
    }
  }
}

export function SessionBeadMark({ session }: { session: Session }) {
  const key = `${session.provider ?? 'claude'}:${session.sessionId}`
  const ids = useSyncExternalStore(
    subscribe,
    () => marks.get(key),
    () => undefined,
  )
  if (!ids) return null
  return (
    <span
      title={`Open Beads issues: ${ids.join(', ')}`}
      style={{
        fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 10,
        color: '#38bdf8',
        border: '1px solid #38bdf855',
        borderRadius: 999,
        padding: '0 6px',
        flexShrink: 0,
      }}
    >
      {beadMarkText(ids)}
    </span>
  )
}
