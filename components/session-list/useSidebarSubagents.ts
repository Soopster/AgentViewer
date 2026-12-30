'use client'

import { useEffect, useState } from 'react'
import type { Session, SubagentSummary } from '@/lib/types'
import { sessionTabKey } from './presentation'

const EMPTY_SUMMARIES: ReadonlyMap<string, SubagentSummary[]> = new Map()
const CACHE_LIMIT = 100

async function readSidebarSubagents(sessionId: string, providerInstanceId: string | undefined, signal: AbortSignal): Promise<SubagentSummary[]> {
  const query = new URLSearchParams({ provider: 'claude', ...(providerInstanceId ? { providerInstanceId } : {}) })
  const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/subagents?${query}`, { signal })
  if (!response.ok) throw new Error(`Subagent read failed (${response.status})`)
  const data = (await response.json()) as { subagents?: SubagentSummary[] }
  return data.subagents ?? []
}

export function useExpandedClaudeSubagents({ sessionId, providerInstanceId }: Session, expanded: boolean) {
  const [subagents, setSubagents] = useState<SubagentSummary[] | null>(null)
  const loading = expanded && subagents === null
  useEffect(() => {
    if (!loading) return
    const controller = new AbortController()
    void readSidebarSubagents(sessionId, providerInstanceId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setSubagents(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setSubagents([])
      })
    return () => controller.abort()
  }, [loading, sessionId, providerInstanceId])
  return { subagents, loading }
}

/** Claude's subagents aren't catalog rows. Discover them when opening the parent, as the TUI does. */
export function useSidebarSubagents(selected: Session | undefined, enabled: boolean) {
  const [summaries, setSummaries] = useState(EMPTY_SUMMARIES)
  const key = selected && sessionTabKey(selected)
  const sessionId = selected?.sessionId
  const provider = selected?.provider ?? 'claude'
  const providerInstanceId = selected?.providerInstanceId
  const revision = selected?.transcriptUpdatedAt ?? selected?.lastModified
  const pending = selected?.isPending
  useEffect(() => {
    if (!enabled || !key || !sessionId || provider !== 'claude' || pending) return
    const controller = new AbortController()
    void readSidebarSubagents(sessionId, providerInstanceId, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return
        setSummaries((previous) => {
          if (JSON.stringify(previous.get(key) ?? []) === JSON.stringify(next)) return previous
          const updated = new Map(previous)
          updated.delete(key)
          if (next.length) updated.set(key, next)
          if (updated.size > CACHE_LIMIT) updated.delete(updated.keys().next().value!)
          return updated
        })
      })
      .catch(() => {})
    return () => controller.abort()
  }, [enabled, key, sessionId, provider, providerInstanceId, revision, pending])
  return enabled ? summaries : EMPTY_SUMMARIES
}
