import { createTurnBurst } from '../../lib/turnBurst'
import { liveTextFlushMs } from './app/timing'

export { createTurnBurst } from '../../lib/turnBurst'

/** A tool card may trail its event by this much while others are arriving; nobody sees it. */
export const TURN_BURST_MS = 48

/** The running turn's own: one, because what it paces is renders of one root. */
export const turnBurst = createTurnBurst(() => Math.max(TURN_BURST_MS, liveTextFlushMs()))
