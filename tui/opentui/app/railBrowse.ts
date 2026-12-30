import { useEffect, useLayoutEffect, useRef } from 'react'
import type { Session } from '../../../lib/types'
import { useCell, type ReadableCell } from '../cell'
import { useStableEvent } from '../useStableEvent'
import { openDelayMs } from './behavior'
import { sessionKey } from './sessionList'
import { DETAIL_OPEN_DELAY_MS } from './timing'

/** How long the highlight may run ahead of the rest of the app for a transcript still being read. */
const READ_WAIT_MS = 150
/** Steps closer together than this are one movement, and only where it ends is opened. */
const SAME_MOVEMENT_MS = 200

export type RailBrowse = {
  /** The row the rail highlights while it is ahead of the selection; null when they agree. */
  browsedKeyCell: ReadableCell<string | null>
  browse: (session: Session) => void
  /** Select what the highlight is on now. False when it already is. */
  settle: () => boolean
  /** Forget the highlight: something else chose the selection. */
  cancel: () => void
}

/**
 * Moving along the rail moves a highlight, and the session it comes to rest on is selected.
 *
 * The selection is the root's, so changing it renders the whole app. A step used to change it at once, to move one
 * highlight, and again when the window and the transcript followed. The highlight is now a cell the rail draws from;
 * the selection, its window and its transcript change together, in one render, when it rests.
 */
export function useRailBrowse({
  selectedKey,
  select,
  open,
  read,
}: {
  selectedKey: string | null
  select: (key: string) => void
  /** Show the session just selected: its window and its transcript. */
  open: (session: Session) => void
  /** Read a transcript that is not at hand, so the selection can arrive with it. Null when there is nothing to wait for. `since` is when the highlight got there. */
  read: (session: Session, since: number) => Promise<unknown> | null
}): RailBrowse {
  const browsedKeyCell = useCell<string | null>(null)
  const pending = useRef<{ session: Session; timer: ReturnType<typeof setTimeout> } | null>(null)
  const settled = useRef<string | null>(null)
  const steppedAt = useRef(-Infinity)
  const take = () => {
    const current = pending.current
    pending.current = null
    if (current) clearTimeout(current.timer)
    return current?.session ?? null
  }
  const cancel = useStableEvent(() => {
    take()
    browsedKeyCell.set(null)
  })
  const settle = useStableEvent(() => {
    const session = take()
    if (!session) return false
    const key = sessionKey(session)
    if (key === selectedKey) {
      browsedKeyCell.set(null)
      return false
    }
    // The highlight stays until the selection is on the screen, or the old row would light up in between.
    settled.current = key
    select(key)
    open(session)
    return true
  })
  const rest = useStableEvent((session: Session, since: number) => {
    const reading = read(session, since)
    if (!reading) {
      settle()
      return
    }
    const arrived = () => {
      if (pending.current?.session === session) settle()
    }
    pending.current = { session, timer: setTimeout(arrived, READ_WAIT_MS) }
    reading.then(arrived, arrived)
  })
  const browse = useStableEvent((session: Session) => {
    take()
    browsedKeyCell.set(sessionKey(session))
    const since = performance.now()
    // A step on its own is not passing by anything: the wait is for a held key, whose later steps still have it.
    const alone = since - steppedAt.current > SAME_MOVEMENT_MS && openDelayMs() <= DETAIL_OPEN_DELAY_MS
    steppedAt.current = since
    pending.current = { session, timer: setTimeout(() => rest(session, since), alone ? 0 : Math.max(DETAIL_OPEN_DELAY_MS, openDelayMs())) }
  })
  useLayoutEffect(() => {
    // The next step can come before this render does; it is not for the selection it catches up with to end it.
    if (settled.current === selectedKey && pending.current) return
    settled.current = null
    cancel()
  }, [selectedKey])
  // Leaving the workspace keeps where the highlight got to.
  useEffect(
    () => () => {
      const session = take()
      if (session) select(sessionKey(session))
    },
    [],
  )
  return { browsedKeyCell, browse, settle, cancel }
}

/** A key that only moves the highlight; any other acts on the session it is on, which must be selected first. */
export function isRailStep(key: { name?: string; ctrl?: boolean; meta?: boolean; option?: boolean }): boolean {
  return !key.ctrl && !key.meta && !key.option && ['j', 'k', 'up', 'down', 'g'].includes(key.name ?? '')
}
