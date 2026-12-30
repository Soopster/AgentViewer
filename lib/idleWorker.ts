// Workers that are asked something now and then are not kept between questions.
//
// Each one is a JavaScript engine with its own heap and its own copy of the code it runs. Starting
// one again takes ~10ms on another thread; four of them sat idle for the life of the app.
export const WORKER_IDLE_MS = 3_000

/** Calls `stop` once `idleMs` pass after the last `idle()`, unless `busy()` comes first. */
export function createIdleStop(stop: () => void, idleMs = WORKER_IDLE_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined
  return {
    busy() {
      clearTimeout(timer)
    },
    idle() {
      clearTimeout(timer)
      timer = setTimeout(stop, idleMs)
      timer.unref?.()
    },
  }
}
