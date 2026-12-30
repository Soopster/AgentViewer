import { useMemo } from 'react'
import { useCellValue, type ReadableCell } from '../../cell'
import { useModAppHost } from '../../../../lib/plugins/useModAppHost'
import type { ModAppSnapshot } from '../../../../lib/plugins/modApp'

type Snapshot = Omit<ModAppSnapshot, 'version' | 'instanceId' | 'commands'>

/** Tells plugins what the app is showing. Draws nothing: it is here so that a change in session activity renders this and not the root. */
export function ModAppPublisher({
  snapshot,
  sessions,
  actions,
}: {
  snapshot: Omit<Snapshot, 'sessions'>
  sessions: ReadableCell<Snapshot['sessions']>
  actions: Parameters<typeof useModAppHost>[1]
}) {
  const listed = useCellValue(sessions)
  useModAppHost(
    useMemo(() => ({ ...snapshot, sessions: listed }), [snapshot, listed]),
    actions,
  )
  return null
}
