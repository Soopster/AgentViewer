'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ProtocolRun, ProtocolRunSnapshot } from '@/lib/agentProtocol'
import { buildCoordinatorEntries, countCoordinatorStates, ENDED_RUN_STATUSES, STALE_RUN_MS } from '@/lib/coordinatorSidebarModel'
import type { CoordinatorPickerFilter } from '@/lib/coordinatorSignals'
import { fetchJson } from '@/lib/web/batch'
import { readReviewedResults } from '@/lib/web/coordinatorReviewed'
import { startPoll } from '@/lib/web/poll'

const RUN_LIMIT = 20
const POLL_MS = 5000

type Feed = { runs: ProtocolRun[]; snapshots: ReadonlyMap<string, ProtocolRunSnapshot> }

function reviewedFor(snapshot: ProtocolRunSnapshot): readonly string[] {
  if (ENDED_RUN_STATUSES.has(snapshot.run.status)) return []
  const lead = snapshot.agents.find((agent) => agent.id === snapshot.run.leadAgentId)
  return lead ? readReviewedResults(lead.providerInstanceId ?? lead.provider, lead.sessionId) : []
}

/** A run whose agents may have moved without the run row saying so. */
const isActive = (run: ProtocolRun) => !ENDED_RUN_STATUSES.has(run.status) && Date.now() - (Date.parse(run.updatedAt) || 0) < STALE_RUN_MS

/** The Coordinator tab's runs, agents, search, filter and folds; it reads only while `enabled`. */
export function useCoordinatorRail(enabled: boolean) {
  const [feed, setFeed] = useState<Feed | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<CoordinatorPickerFilter>('all')
  const [folds, setFolds] = useState<ReadonlySet<string>>(() => new Set())

  useEffect(() => {
    if (!enabled) return
    let live = true
    let held: Feed = { runs: [], snapshots: new Map() }
    let signature = ''
    const stop = startPoll(
      async () => {
        try {
          const response = await fetchJson(`/api/agent-protocol/runs?limit=${RUN_LIMIT}`)
          const body = response.body as { runs?: ProtocolRun[]; error?: string } | null
          if (!response.ok) throw new Error(body?.error ?? `HTTP ${response.status}`)
          const runs = body?.runs ?? []
          // A snapshot carries the whole board, so an unchanged quiet run is not read again.
          const read = await Promise.all(
            runs.map(async (run) => {
              const known = held.snapshots.get(run.id)
              if (known?.run.updatedAt === run.updatedAt && !isActive(run)) return known
              const snapshot = await fetchJson(`/api/agent-protocol/runs/${encodeURIComponent(run.id)}`).catch(() => null)
              return snapshot?.ok ? (snapshot.body as ProtocolRunSnapshot) : known
            }),
          )
          if (!live) return
          held = { runs, snapshots: new Map(read.flatMap((snapshot) => (snapshot ? [[snapshot.run.id, snapshot] as const] : []))) }
          const next = JSON.stringify([
            runs,
            read.map((snapshot) => snapshot && [snapshot.eventCursor, snapshot.agents, snapshot.tasks.map((task) => [task.id, task.updatedAt])]),
          ])
          setError(null)
          if (next === signature) return false
          signature = next
          setFeed(held)
        } catch (err) {
          if (live) setError(err instanceof Error ? err.message : String(err))
          throw err
        }
      },
      POLL_MS,
      { maxMs: 20_000 },
    )
    return () => {
      live = false
      stop()
    }
  }, [enabled])

  const entries = useMemo(
    () => (feed ? buildCoordinatorEntries(feed.runs, feed.snapshots, filter, reviewedFor, [], query, folds) : []),
    [feed, filter, query, folds],
  )
  const counts = useMemo(() => (feed ? countCoordinatorStates(feed.runs, feed.snapshots, [], reviewedFor) : null), [feed])
  const toggleFold = useCallback(
    (key: string) =>
      setFolds((current) => {
        const next = new Set(current)
        if (!next.delete(key)) next.add(key)
        return next
      }),
    [],
  )

  return { entries, counts, error, loading: !feed && !error, query, setQuery, filter, setFilter, toggleFold }
}

export type CoordinatorRail = ReturnType<typeof useCoordinatorRail>
