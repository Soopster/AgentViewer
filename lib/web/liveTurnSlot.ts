/**
 * A browser opens six connections to a server and each window keeps two streams of its own, so two
 * windows side by side that each also followed a running turn would leave none for anything else.
 * Sending always gets its stream. A window that only watches gets one when no other turn is followed.
 */
const NAME = 'brumby:live-turn'
const locks = () => (typeof navigator === 'undefined' ? undefined : navigator.locks)

function hold(options: LockOptions): Promise<(() => void) | null> {
  return new Promise((resolve) => {
    void locks()!
      .request(NAME, options, (lock) => {
        if (!lock) {
          resolve(null)
          return
        }
        return new Promise<void>((release) => resolve(release))
      })
      .catch(() => resolve(null))
  })
}

export function holdLiveTurnSlot(): () => void {
  if (!locks()) return () => {}
  // Never waited for: a watcher holding the slot must not delay a send.
  const held = hold({ mode: 'shared' })
  return () => {
    void held.then((release) => release?.())
  }
}

/** Null when another turn is already being followed in this browser. */
export async function takeLiveTurnSlot(): Promise<(() => void) | null> {
  return locks() ? hold({ mode: 'exclusive', ifAvailable: true }) : () => {}
}
