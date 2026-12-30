import { useEffect, useMemo, useState, type RefObject } from 'react'
import type { ScrollBoxRenderable } from '@opentui/core'
import { addedLinesOfRows, useCodeSeenGroups, type SeenDiffRow } from '../../../lib/comprehension/useCodeSeen'
import { useWindowVisible } from '../windowActivity'
import { diffRowAt, type DiffGeometry } from './geometry'

/**
 * The added lines wholly inside a diff viewport count as read once it holds
 * still for the dwell (Comprehension debt). Row paths are a git diff's, so they
 * resolve against the top of the checkout holding `repoCwd`. Inert while the
 * Comprehension plugin is off.
 */
export function useDiffSeen(
  rows: readonly SeenDiffRow[],
  geometry: DiffGeometry,
  top: number,
  viewportHeight: number,
  repoCwd: string | null | undefined,
  shown: boolean,
): void {
  const visible = useWindowVisible()
  const groups = useMemo(() => {
    if (!shown || !visible || !repoCwd || geometry.length === 0 || rows.length === 0) return []
    return addedLinesOfRows(rows.slice(diffRowAt(geometry, top), diffRowAt(geometry, top + Math.max(1, viewportHeight) - 1) + 1))
  }, [geometry, repoCwd, rows, shown, top, viewportHeight, visible])
  useCodeSeenGroups(groups, groups.length > 0, repoCwd)
}

/** A scrollbox's scroll position as state, for views that scroll it imperatively. */
export function useScrollTop(scrollRef: RefObject<ScrollBoxRenderable | null>, active: boolean): number {
  const [top, setTop] = useState(0)
  useEffect(() => {
    const bar = active ? scrollRef.current?.verticalScrollBar : null
    if (!bar) return undefined
    setTop(scrollRef.current?.scrollTop ?? 0)
    const changed = ({ position }: { position: number }) => setTop(position)
    bar.on('change', changed)
    return () => {
      bar.off('change', changed)
    }
  }, [active, scrollRef])
  return top
}
