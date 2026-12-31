import { useEffect, useRef } from 'react'
import type { CliRenderer } from '@opentui/core'
import type { PendingPermission } from '../../lib/permissions'
import type { RunningSessionRef } from '../../lib/types'
import { useCellEffect, type ReadableCell } from './cell'

type Terminal = Pick<CliRenderer, 'setProgramStatus'> & {
  on(event: 'capabilities', listener: () => void): void
  off(event: 'capabilities', listener: () => void): void
  capabilities?: { program_status: boolean } | null
}
type Activity = 'question' | 'permission' | 'working' | 'idle'

function activity(running: RunningSessionRef[], asks: Map<string, PendingPermission[]>): Activity {
  for (const group of asks.values()) {
    for (const ask of group) if (!ask.questions?.length) return 'permission'
  }
  if (asks.size) return 'question'
  return running.length ? 'working' : 'idle'
}

// One terminal-wide record, independent of the selected tab. Never include provider text.
export function useProgramStatus(
  renderer: Terminal,
  running: ReadableCell<RunningSessionRef[]>,
  asks: ReadableCell<Map<string, PendingPermission[]>>,
  ready: boolean,
) {
  const sent = useRef<Activity | null>(null)
  useEffect(
    () => () => {
      if (sent.current) renderer.setProgramStatus({ state: 'clear' })
      sent.current = null
    },
    [renderer, ready],
  )
  useCellEffect(
    [running, asks],
    () => {
      if (!ready) return
      const publish = () => {
        if (!renderer.capabilities?.program_status) return
        const state = activity(running.get(), asks.get())
        if (sent.current === state) return
        const queued = renderer.setProgramStatus(
          state === 'permission' || state === 'question' ? { state: 'blocked', kind: state, app: 'brumby' } : { state, app: 'brumby' },
        )
        if (queued) sent.current = state
      }
      publish()
      renderer.on('capabilities', publish)
      return () => {
        renderer.off('capabilities', publish)
      }
    },
    [renderer, ready],
  )
}
