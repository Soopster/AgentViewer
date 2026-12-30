import { useLayoutEffect } from 'react'
import type { Cell } from '../../cell'
import { useStripItems } from '../../../../lib/plugins/useStripItems'
import type { StripItemEntry } from '../../../../lib/plugins/stripItems'

/** Follows the plugins' strip readings for the composer strip. Draws nothing: a reading that moves renders this and the strip, not the root. */
export function StripItemsFeed({
  cwd,
  sessionKey,
  services,
  active,
  into,
}: {
  cwd: string
  sessionKey: string | null
  services: Parameters<typeof useStripItems>[3]
  active: boolean
  into: Cell<StripItemEntry[]>
}) {
  const items = useStripItems('tui', cwd, sessionKey, services, active)
  useLayoutEffect(() => {
    into.set(items)
  }, [into, items])
  return null
}
