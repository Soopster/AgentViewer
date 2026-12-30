import { PanGestureRecognizer } from 'nitro-ui-renderer'
import { useMemo } from 'react'
import { phone } from '../state/phone'
import { useStableEvent } from './useStableEvent'

/** A finger moving this fast, in points a second, and mostly sideways is a swipe and not a crooked scroll. */
const SWIPE_SPEED = 300

/**
 * Sideways swipes, and `onPull` for a finger pulling the content down. The gesture never begins: it
 * watches, and leaves scrolling and the system's back swipe alone.
 */
export function useSwipe({ onLeft, onRight, onPull }: { onLeft?: () => void; onRight?: () => void; onPull?: () => void }) {
  const moved = useStableEvent((x: number, y: number) => {
    if (Math.abs(x) > SWIPE_SPEED && Math.abs(x) > Math.abs(y) * 2) {
      if (phone?.touchingWideCode()) return
      if (x < 0) onLeft?.()
      else onRight?.()
    } else if (y > 0) onPull?.()
  })
  return useMemo(() => {
    const pan = new PanGestureRecognizer()
    pan.gestureRecognizerShouldBegin = (recognizer, view) => {
      const { x, y } = recognizer.velocity(view)
      moved(x, y)
      return false
    }
    return [pan]
  }, [moved])
}
