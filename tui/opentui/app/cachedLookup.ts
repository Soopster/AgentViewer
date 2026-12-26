// OpenTUI's `findDescendantById` walks the whole subtree, and under a mounted
// transcript that is every card. Callers that ask for the same few frames on
// every layout pass remember the node and re-walk only when it is gone.
type Lookup = { id: string; isDestroyed?: boolean }
type Root<N extends Lookup> = { findDescendantById(id: string): N | undefined | null }

export function createCachedLookup<N extends Lookup>(root: Root<N>): (id: string) => N | undefined {
  const known = new Map<string, N>()
  return (id) => {
    const cached = known.get(id)
    if (cached && cached.id === id && !cached.isDestroyed) return cached
    const found = root.findDescendantById(id) ?? undefined
    if (found) known.set(id, found)
    else known.delete(id)
    return found
  }
}
