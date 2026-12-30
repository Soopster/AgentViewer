import type { TuiTranscriptCard as Card } from '../format'

// Directory keys are immutable across page turns. Store only one-based
// offsets in an open-addressed table. Always compare the original strings.
// One directory can serve several readers without retaining any page bodies.
function hash(key: string) {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619)
  return h ^ (h >>> 16)
}

export class ScrollbackPositions {
  private readonly slots: Uint8Array | Uint16Array | Uint32Array
  private readonly overflow = new Map<string, number>()
  private readonly duplicates = new Map<string, number>()

  constructor(private readonly keys: readonly string[]) {
    const capacity = 2 ** Math.ceil(Math.log2(Math.max(2, keys.length * 1.5)))
    const Slots = keys.length <= 255 ? Uint8Array : keys.length <= 65535 ? Uint16Array : Uint32Array
    this.slots = new Slots(capacity)
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!
      const slot = this.slot(key)
      const prior = slot < 0 ? this.overflow.get(key) : this.slots[slot]
      if (prior && !this.duplicates.has(key)) this.duplicates.set(key, prior - 1)
      if (slot < 0) this.overflow.set(key, i + 1)
      else this.slots[slot] = i + 1
    }
  }

  // Bound work even for provider-generated IDs that cluster in one bucket.
  private slot(key: string) {
    const mask = this.slots.length - 1
    const start = hash(key)
    for (let i = 0; i < 16; i++) {
      const slot = (start + i) & mask
      const offset = this.slots[slot]!
      if (!offset || this.keys[offset - 1] === key) return slot
    }
    return -1
  }

  get unique() {
    return !this.duplicates.size
  }
  first(key: string) {
    return this.duplicates.get(key) ?? this.last(key)
  }
  last(key: string) {
    const slot = this.slot(key)
    const offset = slot < 0 ? this.overflow.get(key) : this.slots[slot]
    return offset ? offset - 1 : undefined
  }
}

const directories = new WeakMap<readonly string[], ScrollbackPositions>()
const projections = new WeakMap<readonly Card[], ScrollbackPositions>()

export function linkScrollbackPositions(cards: Card[], keys: string[], start: number, mounted: Card[]) {
  if (cards.length !== keys.length) return
  for (let i = 0; i < mounted.length; i++) if (keys[start + i] !== mounted[i]!.key) return
  let positions = directories.get(keys)
  if (!positions) directories.set(keys, (positions = new ScrollbackPositions(keys)))
  projections.set(cards, positions)
}

export function scrollbackPositions(cards: readonly Card[]) {
  return projections.get(cards)
}
