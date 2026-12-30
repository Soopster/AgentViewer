// Browser-safe half of the session marks.
export type BeadSessionMark = { provider: string; sessionId: string; ids: string[] }
/** Row text: the issue's id, or how many there are. */
export const beadMarkText = (ids: readonly string[]) => (ids.length === 1 ? `◈${ids[0]!.replace(/^[a-z]+-/, '')}` : `◈${ids.length}`)
