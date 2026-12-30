'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { WorkerPoolContext } from '@pierre/diffs/react'
import { getOrCreateWorkerPoolSingleton, terminateWorkerPoolSingleton } from '@pierre/diffs/worker'
import { DIFF_HIGHLIGHTER_OPTIONS, DIFF_WORKER_POOL_OPTIONS } from '@/components/pierreDiffWorker'

// The library's own provider ends the workers as the last diff unmounts. Scrolling and switching sessions
// unmount the last diff all the time, and a new pair of workers loads its whole program again.
const KEEP_IDLE_MS = 15_000

let holders = 0
let idle: ReturnType<typeof setTimeout> | undefined

function endWhenIdle() {
  clearTimeout(idle)
  idle = setTimeout(() => {
    if (holders === 0) terminateWorkerPoolSingleton()
  }, KEEP_IDLE_MS)
}

/** Every diff on the page shares one pool: never use the library's `WorkerPoolContextProvider` beside this. */
export function DiffWorkerPool({
  children,
  highlighterOptions = DIFF_HIGHLIGHTER_OPTIONS,
}: {
  children: ReactNode
  highlighterOptions?: typeof DIFF_HIGHLIGHTER_OPTIONS
}) {
  const [pool] = useState(() => {
    if (typeof window === 'undefined') return undefined
    // A render that is thrown away never holds the pool, so it is given a time to end from here.
    if (holders === 0) endWhenIdle()
    return getOrCreateWorkerPoolSingleton({ poolOptions: DIFF_WORKER_POOL_OPTIONS, highlighterOptions })
  })
  useEffect(() => {
    holders += 1
    clearTimeout(idle)
    return () => {
      holders -= 1
      if (holders === 0) endWhenIdle()
    }
  }, [])
  return <WorkerPoolContext.Provider value={pool}>{children}</WorkerPoolContext.Provider>
}
