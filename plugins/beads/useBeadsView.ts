// What both renderers' views share: the board, a poll, and one action at a time.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { indexBeads, type Bead } from '../../lib/beads/model'
import type { BeadOperation } from '../../lib/beads/operations'
import type { BeadsMutation, BeadsSessionRef, BeadsSnapshot, PluginBeadsService } from '../../lib/plugins/beads'

const POLL_MS = 4000
const NONE: Bead[] = []

export function useBeadsView(service: PluginBeadsService, cwd: string) {
  const [captured, setCaptured] = useState<{ cwd: string; text: string; value: BeadsSnapshot } | null>(null)
  const [notice, setNotice] = useState<{ text: string; failed: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false),
    alive = useRef(true),
    current = useRef(cwd)
  current.current = cwd
  const snapshot = captured?.cwd === cwd ? captured.value : null
  // An unchanged board keeps its identity, so an idle poll re-renders nothing.
  const accept = useCallback(
    (value: BeadsSnapshot) => {
      if (!alive.current || current.current !== cwd) return
      const text = JSON.stringify([value.exists, value.board, value.formulas, value.problems])
      setCaptured((previous) => (previous?.cwd === cwd && previous.text === text ? previous : { cwd, text, value }))
    },
    [cwd],
  )
  useEffect(() => {
    alive.current = true
    const controller = new AbortController()
    const load = () =>
      service
        .read(cwd, controller.signal)
        .then(accept)
        .catch((error) => {
          if (!controller.signal.aborted) setNotice({ text: error instanceof Error ? error.message : String(error), failed: true })
        })
    void load()
    const timer = setInterval(() => {
      void load()
    }, POLL_MS)
    return () => {
      alive.current = false
      controller.abort()
      clearInterval(timer)
    }
  }, [service, cwd, accept])
  const issues = snapshot?.board.issues ?? NONE
  const index = useMemo(() => indexBeads(issues), [issues])
  const run = useCallback(
    async <T extends BeadsMutation>(work: () => Promise<T>): Promise<T | null> => {
      if (lock.current) return null
      lock.current = true
      setBusy(true)
      setNotice(null)
      try {
        const value = await work()
        accept(value)
        if (alive.current) setNotice({ text: value.result.message, failed: false })
        return value
      } catch (error) {
        if (alive.current) setNotice({ text: error instanceof Error ? error.message : String(error), failed: true })
        return null
      } finally {
        lock.current = false
        if (alive.current) setBusy(false)
      }
    },
    [accept],
  )
  return {
    snapshot,
    issues,
    index,
    notice,
    busy,
    setNotice,
    apply: (operation: BeadOperation) => run(() => service.apply(cwd, operation)),
    dispatch: (id: string, provider: string) => run(() => service.dispatch(cwd, id, provider)),
    coordinate: (id: string, provider: string, session?: BeadsSessionRef | null) => run(() => service.coordinate(cwd, id, provider, session)),
    distill: (id: string, name: string) => run(() => service.distill(cwd, id, name)),
    checkGates: () => run(() => service.checkGates(cwd)),
  }
}
