/** @jsxImportSource @opentui/react */
import { useDistinctState } from '../../useDistinctState'
import { useRef } from 'react'
import { TranscriptDetailCache } from '../../transcriptDetailCache'
import { type ContextUsage } from '../../../../lib/types'

export function useSessionCaches() {
  const [ownedDetailCache] = useDistinctState(() => new TranscriptDetailCache())
  const sessionDetailCacheRef = useRef(ownedDetailCache)
  const sessionContextUsageCacheRef = useRef(new Map<string, ContextUsage | null>())
  const sessionMetadataFetchedAtRef = useRef(new Map<string, number>())
  const sessionMetadataInFlightRef = useRef(new Set<string>())

  return {
    sessionDetailCacheRef,
    sessionContextUsageCacheRef,
    sessionMetadataFetchedAtRef,
    sessionMetadataInFlightRef,
  }
}
