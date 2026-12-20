import type { TuiTranscriptCard as Card } from '../format'
import { mergeFileEditStats } from '../../lib/turnEditStats'
import { isStreamGhostCard, isThinkingOnlyCard, streamGroupKey } from './app/streamGhost'
import { mergeSubagentRun } from './app/subagentCards'
import { latestTaskStrip, type TaskStripState } from './app/todoStripModel'
import { canonicalToolName } from '../format/tools'
import type { PageRow } from './transcriptPages'

export type ScrollbackView = { showThinking: boolean; showSubagents: boolean }
// Only the navigation fields cross the worker boundary for offscreen rows.
// Keep prompt previews for sticky headers and the outline, never reply bodies.
type Entry = [key: string, role: Card['role'], category: Card['category'], time: number | undefined,
  lines: number, chars: number, calls: number, failures: number, preview: Card['lines'] | undefined,
  edits: Card['fileEdits'], subagents: Card['subagents'], latest: number | undefined]
export type ScrollbackIndex = { id: string; entries: Entry[]; task: TaskStripState | null }
type Summary = { lines: number; chars: number; calls: number; failures: number; latest?: number }
const summaries = new WeakMap<Card, Summary>()
export function scrollbackSummary(card: Card) { return summaries.get(card) }

// Same order as projectTranscriptCards: filter, coalesce subagents, drop
// ghosts, THEN group tools. Each page boundary is a complete display row.
export function indexScrollback(input: PageRow[], view: ScrollbackView, hydrate: (row: PageRow) => Card) {
  const filtered = input.filter(({ card }) => card.category !== 'system'
    && (view.showThinking || !isThinkingOnlyCard(card)) && (view.showSubagents || !card.subagentDepth))
  const rows: PageRow[] = []
  const starts: number[] = []
  const index: ScrollbackIndex = { id: crypto.randomUUID(), entries: [], task: null }
  let tools = false
  for (let i = 0; i < filtered.length;) {
    const row = filtered[i]!
    let end = i + 1
    if (row.card.subagents) while (end < filtered.length && filtered[end]!.card.subagents) end++
    const merged = end > i + 1 ? mergeSubagentRun(filtered.slice(i, end).map(hydrate)) : undefined
    const card = merged ?? (row.blocks ? hydrate(row) : row.card)
    i = end
    if (isStreamGhostCard(card)) continue
    const tool = card.category === 'technical'
    if (!tool || !tools) starts.push(rows.length)
    tools = tool
    if (card.lines[0]?.text.startsWith('tool TodoWrite') || card.toolNames?.some(name => canonicalToolName(name) === 'TodoWrite')) {
      index.task = latestTaskStrip([card])
    }
    rows.push(merged ? { card: merged } : row)
  }
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i]!
    const end = starts[i + 1] ?? rows.length
    const first = rows[start]!.card
    const count = end - start
    let failures = 0
    let latest = first.timestampMs
    for (let j = start; j < end; j++) {
      const card = rows[j]!.card
      if (card.lines.some(line => line.tone === 'result_error')) failures++
      if (card.timestampMs != null && (latest == null || latest < card.timestampMs)) latest = card.timestampMs
    }
    index.entries.push([
      count === 1 ? first.key : streamGroupKey(first.key, rows[end - 1]!.card.key, count),
      first.role, first.category, first.timestampMs, count > 1 ? count : first.expandedLines.length,
      first.markdownContent?.length ?? 0, first.category === 'technical' ? count : 0, failures,
      first.role === 'user' ? first.lines : undefined,
      count === 1 ? first.fileEdits : mergeFileEditStats(rows.slice(start, end).map(row => row.card.fileEdits)),
      first.subagents, latest,
    ])
  }
  return { rows, starts, index }
}

const navigation = new WeakMap<ScrollbackIndex, Card[]>()
const empty: Card['lines'] = []
const failure: Card['lines'] = [{ text: '', tone: 'result_error' }]
// These stand in only for navigation and measurement. The mounted reader
// window is constrained to the hydrated interval, never to these entries.
export function scrollbackCards(index: ScrollbackIndex, start: number, mounted: Card[]): Card[] {
  if (!start && mounted.length === index.entries.length) return mounted
  let cards = navigation.get(index)
  if (!cards) {
    cards = index.entries.map(([key, role, category, timestampMs, lines, chars, calls, failures, preview, fileEdits, subagents, latest]) => {
      const card: Card = {
        key, role, category, timestampMs, fileEdits, subagents, autoFold: category === 'technical' || category === 'diff',
        label: '', compactSummary: '', lines: preview ?? (failures ? failure : empty), expandedLines: empty,
        searchText: '', searchHaystackLower: '',
      }
      summaries.set(card, { lines, chars, calls, failures, latest })
      return card
    })
    navigation.set(index, cards)
  }
  const result = cards.slice()
  for (let i = 0; i < mounted.length; i++) result[start + i] = mounted[i]!
  return result
}
