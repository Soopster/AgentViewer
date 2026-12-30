import type { TuiSessionDetail } from '../../lib/tui/service'

const sources = new WeakMap<object, WeakMap<object, WeakMap<object, number>>>()
const sizes = new WeakMap<object, number>()
/** Conservative JS payload estimate, not RSS. Inspect data properties only:
 * card search/preview getters must stay lazy while accounting for retention. */
export function transcriptPayloadBytes(detail: TuiSessionDetail): number {
  const cached = sizes.get(detail)
  if (cached !== undefined) return cached
  // Polls deliver a fresh detail wrapper while preserving the immutable source
  // arrays. Reuse its accounting, just as rendering reuses their identities.
  const raw = detail.rawMessages
  const threaded = detail.threadedMessages
  const cards = detail.transcriptCards ?? threaded
  const sourceSize = raw && threaded && cards ? sources.get(raw)?.get(threaded)?.get(cards) : undefined
  if (sourceSize !== undefined) {
    sizes.set(detail, sourceSize)
    return sourceSize
  }
  const bytes = graphBytes(detail)
  sizes.set(detail, bytes)
  if (raw && threaded && cards) {
    let byThreaded = sources.get(raw)
    if (!byThreaded) sources.set(raw, (byThreaded = new WeakMap()))
    let byCards = byThreaded.get(threaded)
    if (!byCards) byThreaded.set(threaded, (byCards = new WeakMap()))
    byCards.set(cards, bytes)
  }
  return bytes
}

// Check for an accessor without allocating a property descriptor for every
// field of every message. Only own enumerable keys are visited.
const lookupGetter: (this: object, key: string) => unknown =
  Reflect.get(Object.prototype, '__lookupGetter__') ??
  function (this: object, key: string) {
    return Object.getOwnPropertyDescriptor(this, key)?.get
  }

function graphBytes(root: object): number {
  const seen = new Set<object>()
  const pending: object[] = [root]
  let bytes = 0
  while (pending.length) {
    const value = pending.pop()
    if (!value || seen.has(value)) continue
    seen.add(value)
    bytes += Array.isArray(value) ? 32 + value.length * 8 : 64
    for (const key of Object.keys(value)) {
      if (lookupGetter.call(value, key)) continue
      const child = (value as Record<string, unknown>)[key]
      if (typeof child === 'string') bytes += child.length * 2
      else if (child && typeof child === 'object') pending.push(child)
    }
  }
  return bytes
}

// Immutable worker rows survive edits, appends and density changes. Account
// for each row independently so replacing one does not walk the entire graph.
// Objects shared across rows are conservatively charged to both.
const rowSizes = new WeakMap<object, number>()
export function transcriptRowBytes(rows: readonly object[]): number {
  let bytes = 32 + rows.length * 8
  for (const row of rows) {
    let size = rowSizes.get(row)
    if (size === undefined) {
      size = graphBytes(row)
      rowSizes.set(row, size)
    }
    bytes += size
  }
  return bytes
}

export function workerTranscriptBytes(info: TuiSessionDetail['info'], raw: readonly object[], threaded: readonly object[], cards: readonly object[]): number {
  return 64 + (info ? graphBytes(info) : 0) + transcriptRowBytes(raw) + transcriptRowBytes(threaded) + transcriptRowBytes(cards)
}
