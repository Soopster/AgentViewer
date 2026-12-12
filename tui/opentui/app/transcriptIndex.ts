import type { TuiTranscriptCard } from '../../format'

export type TranscriptIndexLookup = {
  get: (key: string) => number | undefined
}
// Build an index only if a detached reader actually asks for one. When the
// visible list is a stable persisted prefix plus a tiny live suffix, reuse the
// prefix lookup across streamed-token arrays and index only that suffix. The
// suffix is checked first to preserve Map's last-key-wins behavior.

export function createLazyTranscriptIndexLookup(
  cards: readonly TuiTranscriptCard[],
  stablePrefix?: { length: number; lookup: TranscriptIndexLookup} 
): TranscriptIndexLookup {
  let indexByKey: Map<string, number> | null = null
  return {
    get(key: string): number | undefined {
      if (!indexByKey) {
        const start = stablePrefix?.length ?? 0
        indexByKey = new Map<string, number>()
        for (let index = start; index < cards.length; index += 1) {
          indexByKey.set(cards[index].key, index)
        }
      }
      const suffixIndex = indexByKey.get(key)
      if (suffixIndex !== undefined) return suffixIndex
      return stablePrefix?.lookup.get(key)
    },
  }
}

// The root and split readers may search the same immutable projection. Keep
// only the last query per projection. Extending it can only remove hits.
const lastSearch = new WeakMap<readonly TuiTranscriptCard[], { query: string; matches: number[] }>()
const noMatches: number[] = []
export function transcriptSearchMatches(cards: readonly TuiTranscriptCard[], query: string): number[] {
  if (!query) return noMatches
  const previous = lastSearch.get(cards)
  if (previous?.query === query) return previous.matches
  const matches: number[] = []
  if (previous && query.includes(previous.query)) {
    for (const index of previous.matches) {
      if (cards[index]!.searchHaystackLower.includes(query)) matches.push(index)
    }
  } else {
    for (let index = 0; index < cards.length; index++) {
      if (cards[index]!.searchHaystackLower.includes(query)) matches.push(index)
    }
  }
  lastSearch.set(cards, { query, matches })
  return matches
}
