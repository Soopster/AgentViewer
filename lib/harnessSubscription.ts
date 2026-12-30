/**
 * The queue between a harness and one reader of its events. `onClose` runs once, however the reader finishes:
 * a reader that breaks out of its loop ends the generator without calling `close`, and a harness that only
 * unsubscribed in `close` kept every such reader for as long as the process ran.
 */
export function createHarnessSubscription<T>(onClose: () => void): {
  push: (event: T) => void
  events: AsyncGenerator<T>
  close: () => void
} {
  const queue: T[] = []
  let wake: (() => void) | null = null
  let closed = false

  const close = () => {
    if (closed) return
    closed = true
    onClose()
    wake?.()
  }

  const events = (async function* (): AsyncGenerator<T> {
    try {
      while (true) {
        while (queue.length > 0) yield queue.shift()!
        if (closed) return
        await new Promise<void>((resolve) => {
          wake = resolve
        })
        wake = null
      }
    } finally {
      close()
      queue.length = 0
    }
  })()

  return {
    push: (event) => {
      if (closed) return
      queue.push(event)
      wake?.()
    },
    events,
    close,
  }
}
