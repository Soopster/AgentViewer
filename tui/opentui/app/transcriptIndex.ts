import { scrollbackPositions } from '../scrollbackPositions'
import { projectedPrefix } from './liveProjection'
import type { TuiTranscriptCard } from '../../format'

export type TranscriptIndexLookup = {
  get: (key: string) => number | undefined
}
// Immutable projections can be revisited in another pane or after a tab
// switch. Keep the original lookup rules: cursor searches use the first
// occurrence, while Map-based anchors use the last.
type CardPositions = { last: Map<string, number>; duplicates?: Map<string, number> }
const positions = new WeakMap<readonly TuiTranscriptCard[], CardPositions>()
function cardPositions(cards: readonly TuiTranscriptCard[]): CardPositions {
  const cached = positions.get(cards)
  if (cached) return cached
  const index: CardPositions = { last: new Map() }
  for (let i = 0; i < cards.length; i++) {
    const key = cards[i]!.key
    const previous = index.last.get(key)
    if (previous !== undefined) {
      index.duplicates ??= new Map()
      if (!index.duplicates.has(key)) index.duplicates.set(key, previous)
    }
    index.last.set(key, i)
  }
  positions.set(cards, index)
  return index
}

export function firstCardIndex(cards: readonly TuiTranscriptCard[], key: string): number {
  const prefix = projectedPrefix(cards)
  if (prefix) {
    const first = firstCardIndex(prefix, key)
    if (first >= 0) return first
    for (let i = prefix.length; i < cards.length; i++) if (cards[i]!.key === key) return i
    return -1
  }
  const directory = scrollbackPositions(cards)
  if (directory) return directory.first(key) ?? -1
  const index = cardPositions(cards)
  return index.duplicates?.get(key) ?? index.last.get(key) ?? -1
}

type PromptIndex = { prompts: TuiTranscriptCard[]; offsets: number[] }
const promptCache = new WeakMap<readonly TuiTranscriptCard[], PromptIndex>()
export function promptIndex(cards: readonly TuiTranscriptCard[]): PromptIndex {
  const cached = promptCache.get(cards)
  if (cached) return cached
  const prefix = projectedPrefix(cards)
  const previous = prefix && promptIndex(prefix)
  let index = previous ?? { prompts: [], offsets: [] }
  for (let i = prefix?.length ?? 0; i < cards.length; i++) {
    if (cards[i]!.role !== 'user') continue
    if (previous && index === previous) index = { prompts: previous.prompts.slice(), offsets: previous.offsets.slice() }
    index.prompts.push(cards[i]!)
    index.offsets.push(i)
  }
  promptCache.set(cards, index)
  return index
}

// Last prompt at or before the given card. No prompt yet yields -1.
export function promptAt(offsets: readonly number[], at: number): number {
  let lo = 0,
    hi = offsets.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (offsets[mid]! <= at) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

// Build an index only if a detached reader actually asks for one. When the
// visible list is a stable persisted prefix plus a tiny live suffix, reuse the
// prefix lookup across streamed-token arrays and index only that suffix. The
// suffix is checked first to preserve Map's last-key-wins behavior.

export function createLazyTranscriptIndexLookup(
  cards: readonly TuiTranscriptCard[],
  stablePrefix?: { length: number; lookup: TranscriptIndexLookup },
): TranscriptIndexLookup {
  const prefix = !stablePrefix && projectedPrefix(cards)
  if (prefix) stablePrefix = { length: prefix.length, lookup: createLazyTranscriptIndexLookup(prefix) }
  let indexByKey: Map<string, number> | null = null
  return {
    get(key: string): number | undefined {
      if (!stablePrefix) {
        const directory = scrollbackPositions(cards)
        return directory ? directory.last(key) : cardPositions(cards).last.get(key)
      }
      if (!indexByKey) {
        const start = stablePrefix.length
        indexByKey = new Map<string, number>()
        for (let index = start; index < cards.length; index += 1) {
          indexByKey.set(cards[index].key, index)
        }
      }
      const suffixIndex = indexByKey.get(key)
      if (suffixIndex !== undefined) return suffixIndex
      return stablePrefix.lookup.get(key)
    },
  }
}

// The root and split readers may search the same immutable projection. Keep
// only the last query per projection. Extending it can only remove hits.
const lastSearch = new WeakMap<readonly TuiTranscriptCard[], { query: string; matches: number[] }>()
const noMatches: number[] = []

// Rebuilding the whole lowercase transcript on rapid reopen creates enough
// allocation churn to raise Bun RSS. Share it across panes and live tails,
// then drop it after a quiet period even if the session stays open.
let haystacks: WeakMap<TuiTranscriptCard, string> | undefined
let searchExpiry: ReturnType<typeof setTimeout> | undefined

export function releaseTranscriptSearchCache() {
  clearTimeout(searchExpiry)
  searchExpiry = undefined
  haystacks = undefined
}

export function searchHaystack(card: TuiTranscriptCard): string {
  const hit = haystacks?.get(card)
  if (hit !== undefined) return hit
  const value = card.searchHaystackLower
  haystacks?.set(card, value)
  return value
}

export function transcriptSearchMatches(cards: readonly TuiTranscriptCard[], query: string): number[] {
  if (!query) return noMatches
  const previous = lastSearch.get(cards)
  if (previous?.query === query) return previous.matches
  // Streaming replaces the open turn. Reuse the settled hits without
  // extending the lifetime of the lowercase history on every token.
  const prefix = projectedPrefix(cards)
  if (prefix) {
    const settled = transcriptSearchMatches(prefix, query)
    let matches = settled
    for (let index = prefix.length; index < cards.length; index++) {
      if (!searchHaystack(cards[index]!).includes(query)) continue
      if (matches === settled) matches = settled.slice()
      matches.push(index)
    }
    lastSearch.set(cards, { query, matches })
    return matches
  }
  haystacks ??= new WeakMap()
  clearTimeout(searchExpiry)
  searchExpiry = setTimeout(releaseTranscriptSearchCache, 15_000)
  searchExpiry.unref?.()
  const matches: number[] = []
  if (previous && query.includes(previous.query)) {
    for (const index of previous.matches) {
      if (searchHaystack(cards[index]!).includes(query)) matches.push(index)
    }
  } else {
    for (let index = 0; index < cards.length; index++) {
      if (searchHaystack(cards[index]!).includes(query)) matches.push(index)
    }
  }
  lastSearch.set(cards, { query, matches })
  return matches
}
