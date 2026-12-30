import { useEffect, useRef, useState } from 'react'
import type { BarItemReading, ShellOverviewBarItem } from '../../lib/plugins/barItems'
import type { PluginShellOverview } from '../../lib/plugins/shellOverview'
import { isPinnedId, pinnedCommandId, withBarItems, type OmniLayout } from './layout'
import { orderWaiting, type OmniLive } from './model'

/** One watched reading. It starts again only when what it watches changes, and another's value is never shown under it. */
function useWatched<T>(
  source: { readonly id: string; readonly watch: (listener: (value: T | null) => void) => () => void } | undefined,
  wanted: boolean,
): T | null {
  const [read, setRead] = useState<{ id: string; value: T | null } | null>(null)
  // The overview is rebuilt often; its `watch` is read when the id changes.
  const latest = useRef(source)
  latest.current = source
  const id = wanted ? source?.id : undefined
  useEffect(() => (id === undefined ? undefined : latest.current?.watch((value) => setRead({ id, value }))), [id])
  return id !== undefined && read?.id === id ? read.value : null
}

/** Every offered item the layout shows. Each is watched on its own, so one changing does not restart the rest. */
function useBarItemReadings(offered: readonly ShellOverviewBarItem[], wanted: readonly ShellOverviewBarItem[]): OmniLive['items'] {
  const [read, setRead] = useState<ReadonlyMap<string, BarItemReading | null>>(() => new Map())
  const latest = useRef(offered)
  latest.current = offered
  const watching = useRef(new Map<string, () => void>())
  const ids = wanted.map((item) => item.id).join('\n')
  useEffect(() => {
    const keep = new Set(ids ? ids.split('\n') : [])
    for (const [id, stop] of watching.current) {
      if (keep.has(id)) continue
      stop()
      watching.current.delete(id)
      setRead((previous) => {
        const next = new Map(previous)
        next.delete(id)
        return next
      })
    }
    for (const item of latest.current) {
      if (!keep.has(item.id) || watching.current.has(item.id)) continue
      watching.current.set(
        item.id,
        item.watch((reading) =>
          setRead((previous) => {
            const before = previous.get(item.id) ?? null
            return JSON.stringify(before) === JSON.stringify(reading) ? previous : new Map(previous).set(item.id, reading)
          }),
        ),
      )
    }
  }, [ids])
  useEffect(
    () => () => {
      for (const stop of watching.current.values()) stop()
      watching.current.clear()
    },
    [],
  )
  return new Map(
    wanted.flatMap((item) => {
      const reading = read.get(item.id)
      return reading ? [[item.key, { item, reading }] as const] : []
    }),
  )
}

/** How long a first click on Stop waits for the second. */
export const STOP_ARM_MS = 3_000

/** Stopping a turn from the bar takes two clicks: the first only arms it. */
export function useStopArm(sessionKey: string | null, running: boolean): { armed: boolean; press: (stop: () => void) => void } {
  const [armedFor, setArmedFor] = useState<string | null>(null)
  const armed = running && sessionKey !== null && armedFor === sessionKey
  // Disarms when the time runs out, the selection moves, or the turn ends.
  useEffect(() => {
    if (armedFor === null) return undefined
    if (!armed) {
      setArmedFor(null)
      return undefined
    }
    const timer = setTimeout(() => setArmedFor(null), STOP_ARM_MS)
    return () => clearTimeout(timer)
  }, [armed, armedFor])
  return {
    armed,
    press: (stop) => {
      if (armed) {
        setArmedFor(null)
        stop()
      } else setArmedFor(sessionKey)
    },
  }
}

/** The bar's watched readings. Each is asked for only while the layout shows it. */
export function useOmniLive(overview: PluginShellOverview | undefined, layout: OmniLayout, shown: boolean): OmniLive {
  const on = (id: string) => shown && layout.some((item) => item.id === id && item.enabled)
  // Kept in step while the bar is up, so a session's place is from when it first asked.
  orderWaiting(overview?.snapshot.waiting ?? [])
  const offered = overview?.barItems ?? []
  const placed = new Set<string>(
    withBarItems(layout, offered)
      .filter((item) => item.enabled)
      .map((item) => item.id),
  )
  const items = useBarItemReadings(offered, shown ? offered.filter((item) => placed.has(item.key)) : [])
  const pinnedIds = new Set(layout.filter((item) => item.enabled && isPinnedId(item.id)).map((item) => pinnedCommandId(item.id)))
  const pinned = pinnedIds.size
    ? new Map((overview?.commands?.list?.() ?? []).filter((command) => pinnedIds.has(command.id)).map((command) => [command.id, command.label]))
    : undefined
  return {
    pinned,
    items,
    pr: useWatched(overview?.pullRequest, on('linked-pr')),
    limit: useWatched(overview?.watchLimit, on('usage')),
  }
}
