import type { TuiTranscriptCard } from '../../format'
import { isStreamGhostCard } from './streamGhost'

type Cards = TuiTranscriptCard[]
type Projection = { variant: object; count: number; cut: number; rows: Cards }

// These links only run from a transient array to its immutable base. Never
// chain one streamed revision to the previous token, or retain the suffix.
const sources = new WeakMap<Cards, { base: Cards; count: number }>()
const projections = new WeakMap<Cards, Projection>()
const prefixes = new WeakMap<readonly TuiTranscriptCard[], Cards>()

export function withLiveSuffix(base: Cards, count: number, suffix: Cards): Cards {
  if (count === base.length && !suffix.length) return base
  if (!count) return suffix
  const result = count === base.length ? base.concat(suffix) : base.slice(0, count)
  if (count !== base.length) for (const card of suffix) result.push(card)
  sources.set(result, { base, count })
  return result
}

export function projectedPrefix(cards: readonly TuiTranscriptCard[]) {
  return prefixes.get(cards)
}

// A visible top-level prompt separates every supported tool and subagent
// grouping, even in views which filter system rows or ghost cards first.
// Reproject the open turn as a unit, including any late tool replacement.
function boundary(base: Cards, count: number) {
  for (let i = count - 1; i >= 0; i--) {
    const card = base[i]!
    if (
      card.role === 'user' &&
      card.category === 'conversation' &&
      !card.autoFold &&
      !card.subagents &&
      !card.subagentDepth &&
      !card.thinkingTranscript &&
      card.lines.some((line) => line.tone !== 'thinking') &&
      !isStreamGhostCard(card)
    )
      return i + 1
  }
  return 0
}

export function projectLiveSuffix(cards: Cards, variant: object, project: (part: Cards) => Cards): Cards {
  const source = sources.get(cards)
  if (!source || source.count < 64) return project(cards)
  const { base, count } = source
  let prefix = projections.get(base)
  if (!prefix || prefix.variant !== variant || prefix.count !== count) {
    const cut = boundary(base, count)
    prefix = { variant, count, cut, rows: cut ? project(base.slice(0, cut)) : [] }
    projections.set(base, prefix)
  }
  if (!prefix.cut) return project(cards)
  const tail = project(cards.slice(prefix.cut))
  if (!tail.length) return prefix.rows
  const rows = prefix.rows.concat(tail)
  prefixes.set(rows, prefix.rows)
  return rows
}
