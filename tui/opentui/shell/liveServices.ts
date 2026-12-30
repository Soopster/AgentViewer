// A service whose value follows cells. The host hands out one bag of services to every surface, so a value that
// changes would change the bag, and with it every open view. A live service is a place in the bag instead: only the
// surfaces that declare it read it, and only they render when it changes.
import { useMemo } from 'react'
import { useDerived, type ReadableCell } from '../cell'

export class LiveService<T> {
  constructor(readonly cell: ReadableCell<T>) {}
}

export const liveService = <T>(cell: ReadableCell<T>): LiveService<T> => new LiveService(cell)

/** The services a surface wants from the host's bag, as values; it renders when one of the live ones changes. */
export function useOfferedServices(provided: object | undefined, wants: (id: string) => boolean): Record<string, unknown> {
  const offered = Object.entries(provided ?? {}).filter(([id, value]) => value && wants(id))
  const live = offered.flatMap(([, value]) => (value instanceof LiveService ? [value.cell as ReadableCell<unknown>] : []))
  const seen = useMemo(() => ({ values: [] as unknown[], count: 0 }), [])
  const count = useDerived(live, () => {
    const values = live.map((cell) => cell.get())
    if (values.length !== seen.values.length || values.some((value, index) => !Object.is(value, seen.values[index]))) {
      seen.values = values
      seen.count += 1
    }
    return seen.count
  })
  return useMemo(
    () => Object.fromEntries(offered.map(([id, value]) => [id, value instanceof LiveService ? value.cell.get() : value] as const).filter(([, value]) => value)),
    // `wants` reads only the surface, which a host is keyed by.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [provided, count],
  )
}
