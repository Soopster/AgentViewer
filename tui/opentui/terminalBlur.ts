import { useRenderer } from '@opentui/react'
import { useEffect, useState } from 'react'

/**
 * Whether the terminal has said it lost focus. Unknown counts as focused: many terminals never
 * report it. For decoration only. A blurred terminal can still be on screen in a split, so
 * anything that says work is running keeps moving.
 */
export function useTerminalBlurred(): boolean {
  const renderer = useRenderer()
  const [blurred, setBlurred] = useState(false)
  useEffect(() => {
    const blur = () => setBlurred(true)
    const focus = () => setBlurred(false)
    renderer.on('blur', blur)
    renderer.on('focus', focus)
    return () => {
      renderer.off('blur', blur)
      renderer.off('focus', focus)
    }
  }, [renderer])
  return blurred
}
