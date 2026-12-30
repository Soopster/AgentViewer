import type { RefObject } from 'react'
import { whileVisible } from '@/lib/web/whileVisible'
import { leaveJoinedTurn } from '../actions/sendMessage'

const RETRY_MS = 1000
const TRIES = 4

/**
 * Joins the session's running turn. A turn is listed as running a moment before it can be joined, and
 * some never can be (one a terminal is running): those are followed through the saved transcript.
 */
export function followWhileRunning(join: (controller: AbortController) => Promise<boolean>, current: RefObject<AbortController | null>): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const attempt = async (left: number) => {
    // A hidden window needs its connection less than the others do; it joins when it is looked at.
    if (document.visibilityState === 'hidden') {
      timer = setTimeout(() => void attempt(left), RETRY_MS)
      return
    }
    const controller = new AbortController()
    current.current = controller
    const joined = await join(controller)
    if (current.current === controller) current.current = null
    if (!joined && !stopped && left > 1) timer = setTimeout(() => void attempt(left - 1), RETRY_MS)
  }
  void attempt(TRIES)
  // Joining ends "running elsewhere", which is what this effect waits on, so it must not end the join.
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

/** Lets go of a joined turn when its session is left, or its window has been hidden a while. */
export function leaveWhenUnseen(current: RefObject<AbortController | null>): () => void {
  return whileVisible(() => () => {
    if (current.current) leaveJoinedTurn(current.current)
    current.current = null
  })
}
