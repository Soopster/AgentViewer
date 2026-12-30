/**
 * Runs jobs one at a time, in the order they were queued; a failed job does not stop the next.
 *
 * Do not write this as `tail = tail.then(job)`. React's development build keeps a record of every
 * promise that points at the one it waited for, so a tail that is never let go keeps every job the
 * process ever queued: the Coordinator's sweep alone filled a day-old dev server with 12GB. Here
 * the tail is dropped as soon as the queue is empty.
 */
export function createSerialQueue(): <T>(job: () => T | Promise<T>) => Promise<T> {
  let tail: Promise<void> | null = null
  return <T>(job: () => T | Promise<T>): Promise<T> => {
    const run = (tail ?? Promise.resolve()).then(() => job())
    // Settles before whoever awaits `run` resumes, so a loop of awaited jobs starts afresh each time.
    const settle = () => {
      if (tail === settled) tail = null
    }
    const settled = run.then(settle, settle)
    tail = settled
    return run
  }
}
