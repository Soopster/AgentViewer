/** What a command hands to the panel: a command cannot pass input to a surface, so it waits here. */
export type ProjectSeed = { message?: string; fromSession?: boolean }
let pending: ProjectSeed | null = null
const listeners = new Set<(seed: ProjectSeed) => void>()

export function seedProjects(seed: ProjectSeed): void {
  if (listeners.size) {
    pending = null
    for (const listener of listeners) listener(seed)
  } else pending = seed
}
export function takeProjectSeed(): ProjectSeed | null {
  const seed = pending
  pending = null
  return seed
}
export function subscribeProjectSeed(listener: (seed: ProjectSeed) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
