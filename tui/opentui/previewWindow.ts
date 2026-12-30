import type { Session } from '../../lib/types'
import { sessionIdentityKey } from './sessionIdentity'

/**
 * A session selected from the rail is shown in a window without becoming a tab. When the
 * selection moves on, that window waits for the next session to take it over. Dropping it at once
 * emptied the layout and rebuilt it for every session browsed: the pins, the split tree and the
 * area's measured height all changed twice, each change a render of the whole root.
 *
 * Returns the waiting window's session, or null when there is none to keep: nothing is selected,
 * or the selection already has a window (laid out, floating or behind a tab).
 */
export function waitingPreview(
  preview: Session | null,
  input: { pins: readonly string[]; selectedKey: string | null; parked: ReadonlySet<string> },
): Session | null {
  const { pins, selectedKey, parked } = input
  if (!preview || !selectedKey || pins.includes(selectedKey) || parked.has(selectedKey)) return null
  return pins.includes(sessionIdentityKey(preview)) ? preview : null
}
