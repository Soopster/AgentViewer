import { useEffect, useState, useSyncExternalStore } from 'react'
import { SPRITE_FRAME_COUNT, SPRITE_TICK_MS } from '../../lib/tamagotchi/model'

function readWebMotion() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches && !document.hidden
}
function subscribeWebMotion(listener: () => void) {
  const media = window.matchMedia('(prefers-reduced-motion: reduce)')
  media.addEventListener('change', listener)
  document.addEventListener('visibilitychange', listener)
  return () => {
    media.removeEventListener('change', listener)
    document.removeEventListener('visibilitychange', listener)
  }
}
export function useWebSpriteMotion() {
  return useSyncExternalStore(subscribeWebMotion, readWebMotion, () => false)
}

export function useSpriteFrame(enabled: boolean) {
  const [frame, setFrame] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const interval = setInterval(() => setFrame((current) => (current + 1) % SPRITE_FRAME_COUNT), SPRITE_TICK_MS)
    return () => clearInterval(interval)
  }, [enabled])
  return enabled ? frame : 0
}
