import type { SystemMessagePayload } from './types'

/** A turn the user stopped ends in an error result whose text is a diagnostic. The transcript says "You stopped this turn" instead. */
export const isStoppedTurnResult = (payload: SystemMessagePayload) => payload.subtype === 'result'
  && typeof payload.terminal_reason === 'string' && payload.terminal_reason.startsWith('aborted_')
