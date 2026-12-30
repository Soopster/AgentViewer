import { useEffect, useRef, useState } from 'react'
import type { PluginShellOverview } from '../../lib/plugins/shellOverview'
import { emptySearchText, localRows, remoteRows, type OmniSearchRow } from './search'

const FETCH_DELAY_MS = 150

/** The search box's rows. A fetched answer is shown only under the query that asked for it. */
export function useOmniSearch(overview: PluginShellOverview | undefined, query: string, limit?: number): { rows: OmniSearchRow[]; empty: string } {
  const [fetched, setFetched] = useState<{ query: string; rows: OmniSearchRow[]; failed: boolean } | null>(null)
  // The overview is rebuilt often, which must not restart a fetch.
  const latest = useRef(overview)
  latest.current = overview
  const needsFetch = Boolean(overview && remoteRows(overview, query, limit))
  useEffect(() => {
    if (!needsFetch) return undefined
    let live = true
    const timer = setTimeout(() => {
      const load = latest.current ? remoteRows(latest.current, query, limit) : null
      void load?.().then(
        (rows) => {
          if (live) setFetched({ query, rows, failed: false })
        },
        () => {
          if (live) setFetched({ query, rows: [], failed: true })
        },
      )
    }, FETCH_DELAY_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query, needsFetch, limit])
  if (!overview) return { rows: [], empty: '' }
  const answer = fetched?.query === query ? fetched : null
  const rows = needsFetch ? (answer?.rows ?? []) : localRows(overview, query, limit)
  return { rows, empty: emptySearchText(overview, query, needsFetch && !answer ? 'loading' : answer?.failed ? 'failed' : 'done') }
}
