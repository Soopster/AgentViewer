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
    return () => { renderer.off('blur', blur); renderer.off('focus', focus) }
  }, [renderer])
  return blurred
}

/** How long without a key, a click or a wheel step before decoration rests. */
export const TERMINAL_REST_MS = 30_000

/**
 * Whether someone is likely looking: the terminal has focus and was touched lately. Many terminals
 * never report focus, and one that does stays focused while its user is away. For decoration only,
 * like the blur above.
 */
export function useTerminalWatched(restAfterMs = TERMINAL_REST_MS): boolean {
  const renderer = useRenderer()
  const blurred = useTerminalBlurred()
  const [resting, setResting] = useState(false)
  useEffect(() => {
    if (blurred) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let touchedAt = performance.now()
    // One timer however fast the input: when it fires early, it waits out the remainder.
    const wait = (ms: number) => {
      timer = setTimeout(() => {
        const left = restAfterMs - (performance.now() - touchedAt)
        if (left > 0) return wait(left)
        timer = undefined
        setResting(true)
      }, ms)
    }
    const touch = () => {
      touchedAt = performance.now()
      if (timer !== undefined) return
      setResting(false)
      wait(restAfterMs)
    }
    touch()
    // The raw stream: OpenTUI consumes mouse events before any input handler sees them.
    renderer.stdin.on('data', touch)
    return () => { clearTimeout(timer); renderer.stdin.off('data', touch) }
  }, [blurred, renderer, restAfterMs])
  return !blurred && !resting
}
