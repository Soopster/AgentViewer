import { useWindowVisible } from '../windowActivity'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { ScrollBoxRenderable } from '@opentui/core'
import { captureDiffAnchor, diffRowWindow, resolveDiffAnchor, type DiffGeometry, type DiffViewportAnchor } from './geometry'

/** Keep file/source reading anchors while mounting only the current row window. */
const SCROLL_RESTORE_RETRIES = 12
const SCROLL_RESTORE_RETRY_MS = 16

export function useDiffViewport(
  scrollRef: RefObject<ScrollBoxRenderable | null>,
  geometry: DiffGeometry,
  documentKey: string,
  ready: boolean,
  viewportHeight: number,
  jumpKey?: string,
  onJump?: (index: number) => void,
  jumpRevision = 0,
  anchorGroup = documentKey,
) {
  const visible = useWindowVisible()
  const [top, setTop] = useState(0)
  const current = useRef<{ geometry: DiffGeometry; key: string; group: string; top: number; preferredKey?: string } | null>(null)
  const lastJump = useRef<string | undefined>(undefined)
  const acceptingScroll = useRef(false)
  const positions = useRef(new Map<string, DiffViewportAnchor>())
  useEffect(() => {
    if (!visible) return
    const bar = scrollRef.current?.verticalScrollBar
    if (!bar) return
    const changed = ({ position }: { position: number }) => {
      if (!acceptingScroll.current) return
      if (current.current) current.current.top = position
      setTop(position)
    }
    bar.on('change', changed)
    return () => {
      bar.off('change', changed)
    }
  }, [scrollRef, visible])

  useLayoutEffect(() => {
    acceptingScroll.current = ready && visible
    if (!ready || !visible) return
    const previous = current.current
    if (previous) {
      positions.current.delete(previous.key)
      positions.current.set(previous.key, captureDiffAnchor(previous.geometry, previous.top, previous.preferredKey))
      if (positions.current.size > 80) positions.current.delete(positions.current.keys().next().value!)
    }
    const previousAnchor = previous?.group === anchorGroup ? captureDiffAnchor(previous.geometry, previous.top, previous.preferredKey) : undefined
    const retainedAnchor = previousAnchor?.keys.some((key) => geometry.indexOf(key) !== undefined) ? previousAnchor : undefined
    const anchor = positions.current.get(documentKey) ?? retainedAnchor
    const jumpIdentity = jumpKey ? JSON.stringify([jumpKey, jumpRevision]) : undefined
    const jumpIndex = jumpKey && jumpIdentity !== lastJump.current ? geometry.indexOf(jumpKey) : undefined
    if (jumpIndex !== undefined || !jumpKey) lastJump.current = jumpIdentity
    if (jumpIndex !== undefined) onJump?.(jumpIndex)
    const targetTop = jumpIndex !== undefined ? geometry.row(jumpIndex)!.top : anchor ? resolveDiffAnchor(geometry, anchor) : 0
    const nextTop = Math.max(0, Math.min(targetTop, geometry.total - viewportHeight))
    current.current = { geometry, key: documentKey, group: anchorGroup, top: nextTop, preferredKey: anchor?.keys[0] }
    setTop(nextTop)
    // The new spacers must finish layout before ScrollBox can accept their full extent. Under OpenTUI 0.6
    // that happens on a later frame than a zero-delay timer, so a restore past the extent laid out so far
    // is clamped; ask again, only while that is the reason it fell short.
    let tries = 0
    let timer: ReturnType<typeof setTimeout>
    const apply = () => {
      const scroll = scrollRef.current
      if (!scroll) return
      scroll.scrollTo(nextTop)
      const extentStillShort = scroll.scrollHeight - scroll.viewport.height < nextTop
      if (extentStillShort && tries++ < SCROLL_RESTORE_RETRIES) timer = setTimeout(apply, SCROLL_RESTORE_RETRY_MS)
    }
    timer = setTimeout(apply, 0)
    return () => {
      clearTimeout(timer)
    }
  }, [anchorGroup, documentKey, geometry, jumpKey, jumpRevision, onJump, ready, scrollRef, viewportHeight, visible])

  return { ...diffRowWindow(geometry, top, viewportHeight), top }
}
