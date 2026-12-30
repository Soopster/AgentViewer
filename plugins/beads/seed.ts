/**
 * A new issue a command wants the panel to start with (`/beads <title>`, "issue from the last
 * reply"). A command cannot pass input to a surface, so it waits here until the panel takes it,
 * or goes straight to one that is already open. Module state: command and view share a bundle.
 */
export type BeadSeed = { title: string; description: string; session: { provider: string; sessionId: string } | null }
let pending: BeadSeed | null = null
const listeners = new Set<(seed: BeadSeed) => void>()

export function seedBead(seed: BeadSeed): void {
  if (listeners.size) {
    pending = null
    for (const listener of listeners) listener(seed)
  } else pending = seed
}
export function takeBeadSeed(): BeadSeed | null {
  const value = pending
  pending = null
  return value
}
export function subscribeBeadSeed(listener: (seed: BeadSeed) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
