import { useEffect, useMemo, useState } from 'react'
import type { TuiTranscriptCard } from '../../format'
import { readLastSeen, writeLastSeen, saveLastSeenAtExit, type LastSeen } from '../../../lib/tuiLastSeen'

/** How long after opening the first read may still bring in what arrived while away. */
const SETTLE_MS = 2_000

export type SinceYouLeft = { cardKey: string; label: string } | null

/** The first card not yet read, and what has happened from it on. Null when nothing is new or it cannot be told. */
export function sinceYouLeft(cards: readonly TuiTranscriptCard[], mark: LastSeen | null, seenAt: number): SinceYouLeft {
  if (!mark) return null
  let start: number
  // Another client looked more recently than this one did.
  if (seenAt > mark.at) start = cards.findIndex((card) => (card.timestampMs ?? 0) > seenAt)
  else {
    const at = cards.findLastIndex((card) => card.key === mark.cardKey)
    // Compacted or rewound away: where the reading stopped is unknown.
    start = at < 0 ? -1 : at + 1
  }
  if (start < 0 || start >= cards.length) return null
  let turns = 0
  let failures = 0
  for (let i = start; i < cards.length; i++) {
    const card = cards[i]!
    if (card.role === 'user') turns++
    if (card.lines.some((line) => line.tone === 'result_error')) failures++
  }
  return {
    cardKey: cards[start]!.key,
    label: [
      'NEW SINCE YOU LEFT',
      turns ? `${turns} turn${turns === 1 ? '' : 's'}` : `${cards.length - start} message${cards.length - start === 1 ? '' : 's'}`,
      failures ? `${failures} failed` : null,
    ]
      .filter(Boolean)
      .join(' · '),
  }
}

/**
 * Marks where this window's reader left off, and records where it leaves off now.
 * The divider is settled shortly after opening and then stays put for the visit.
 * It is written only on leaving, and only if there was more to read than before.
 */
export function useSinceYouLeft({
  sessionKey,
  cards,
  ready,
  reading,
  seenAt,
}: {
  sessionKey: string
  cards: readonly TuiTranscriptCard[]
  ready: boolean
  /** The window is on screen and following the tail. */
  reading: boolean
  seenAt: number
}): SinceYouLeft {
  const visit = useMemo(
    () => ({
      key: sessionKey,
      seenAt,
      openedAt: Date.now(),
      mark: null as Promise<LastSeen | null> | null,
      latest: null as LastSeen | null,
    }),
    [sessionKey],
  )
  const [found, setFound] = useState<{ visit: typeof visit; value: SinceYouLeft } | null>(null)
  useEffect(() => {
    visit.mark = readLastSeen(visit.key)
    const save = () => {
      if (visit.latest) saveLastSeenAtExit(visit.key, visit.latest)
    }
    process.once('exit', save)
    return () => {
      process.off('exit', save)
      if (visit.latest) void writeLastSeen(visit.key, visit.latest)
    }
  }, [visit])

  const lastKey = cards.findLast((card) => !card.key.startsWith('live-') && !card.key.startsWith('activity-summary:'))?.key
  useEffect(() => {
    if (reading && ready && lastKey && visit.latest?.cardKey !== lastKey) {
      visit.latest = { cardKey: lastKey, at: Date.now() }
    }
  }, [visit, reading, ready, lastKey])

  useEffect(() => {
    if (!ready || !cards.length || found?.visit === visit || Date.now() - visit.openedAt > SETTLE_MS) return
    let cancelled = false
    void visit.mark?.then((mark) => {
      if (cancelled) return
      const value = sinceYouLeft(cards, mark, visit.seenAt)
      if (value) setFound({ visit, value })
    })
    return () => {
      cancelled = true
    }
  }, [visit, cards, ready, found])
  return found?.visit === visit ? found.value : null
}
