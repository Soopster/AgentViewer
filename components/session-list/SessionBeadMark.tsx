'use client'

import { useSyncExternalStore } from 'react'
import { beadMarkText, type BeadSessionMark } from '@/lib/beads/markText'
import type { Session } from '@/lib/types'

// One poll shared by every row; it runs only while a row is mounted and the tab is visible.
const POLL_MS = 10_000
let marks = new Map<string, string[]>()
let signature = ''
let timer: ReturnType<typeof setInterval> | null = null
const listeners = new Set<() => void>()

async function refresh() {
  if (document.visibilityState === 'hidden') return
  try {
    const response = await fetch('/api/beads?marks=1', { cache: 'no-store' })
    if (!response.ok) return
    const text = await response.text()
    if (text === signature) return
    signature = text
    marks = new Map((JSON.parse(text).result as BeadSessionMark[]).map(mark => [`${mark.provider}:${mark.sessionId}`, mark.ids]))
    for (const listener of listeners) listener()
  } catch { /* the last marks stay */ }
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!timer) { void refresh(); timer = setInterval(() => { void refresh() }, POLL_MS) }
  return () => { listeners.delete(listener); if (!listeners.size && timer) { clearInterval(timer); timer = null } }
}

export function SessionBeadMark({ session }: { session: Session }) {
  const key = `${session.provider ?? 'claude'}:${session.sessionId}`
  const ids = useSyncExternalStore(subscribe, () => marks.get(key), () => undefined)
  if (!ids) return null
  return <span title={`Open Beads issues: ${ids.join(', ')}`} style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: '#38bdf8', border: '1px solid #38bdf855', borderRadius: 999, padding: '0 6px', flexShrink: 0 }}>{beadMarkText(ids)}</span>
}
