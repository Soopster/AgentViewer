import { linkScrollbackPositions } from './scrollbackPositions'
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
// Use contiguous numeric columns for height and activity scans. A pane
// holds one directory, independent of how many ranges it subsequently reads.
const roles: Card['role'][] = ['user', 'assistant', 'system']
const categories: Card['category'][] = ['conversation', 'technical', 'diff', 'system', 'insight']

export function scrollbackEntries(length: number) {
  return {
    keys: new Array<string>(length),
    kinds: new Uint8Array(length),
    timestamps: new Float64Array(length),
    latest: new Float64Array(length),
    lines: new Uint32Array(length),
    chars: new Uint32Array(length),
    calls: new Uint32Array(length),
    failures: new Uint32Array(length),
    prompts: new Map<number, Card['lines']>(),
    edits: new Map<number, NonNullable<Card['fileEdits']>>(),
    subagents: new Map<number, NonNullable<Card['subagents']>>(),
  }
}
type Entries = ReturnType<typeof scrollbackEntries>
export type ScrollbackIndex = { id: string; entries: Entries; task: TaskStripState | null }

// Same order as projectTranscriptCards: filter, coalesce subagents, drop
// ghosts, THEN group tools. Each page boundary is a complete display row.
export function indexScrollback(input: PageRow[], view: ScrollbackView, hydrate: (row: PageRow) => Card) {
  const filtered = input.filter(({ card }) => card.category !== 'system'
    && (view.showThinking || !isThinkingOnlyCard(card)) && (view.showSubagents || !card.subagentDepth))
  const rows: PageRow[] = []
  const starts: number[] = []
  let task: TaskStripState | null = null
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
      task = latestTaskStrip([card])
    }
    rows.push(merged ? { card: merged } : row)
  }
  const entries = scrollbackEntries(starts.length)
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
    entries.keys[i] = count === 1 ? first.key : streamGroupKey(first.key, rows[end - 1]!.card.key, count)
    const role = roles.indexOf(first.role)
    const category = categories.indexOf(first.category)
    if (role < 0 || category < 0) throw new Error('Unknown Scrollback row kind')
    entries.kinds[i] = category * roles.length + role
    entries.timestamps[i] = first.timestampMs ?? NaN
    entries.latest[i] = latest ?? NaN
    entries.lines[i] = count > 1 ? count : first.expandedLines.length
    entries.chars[i] = first.markdownContent?.length ?? 0
    entries.calls[i] = first.category === 'technical' ? count : 0
    entries.failures[i] = failures
    if (first.role === 'user') entries.prompts.set(i, first.lines)
    const edits = count === 1 ? first.fileEdits : mergeFileEditStats(rows.slice(start, end).map(row => row.card.fileEdits))
    if (edits?.length) entries.edits.set(i, edits)
    if (first.subagents) entries.subagents.set(i, first.subagents)
  }
  return { rows, starts, index: { id: crypto.randomUUID(), entries, task } }
}

const navigation = new WeakMap<ScrollbackIndex, Card[]>()
const empty: Card['lines'] = []
const failure: Card['lines'] = [{ text: '', tone: 'result_error' }]
// Navigation and measurement share the worker's columns. No per-row
// metadata copy or WeakMap summary. Only hydrated cards reach the body renderer.
class NavigationRow implements Card {
  constructor(private readonly data: Entries, private readonly i: number) {}
  get key() { return this.data.keys[this.i]! }
  get role() { return roles[this.data.kinds[this.i]! % roles.length]! }
  get category() { return categories[Math.floor(this.data.kinds[this.i]! / roles.length)]! }
  get timestampMs() {
    const time = this.data.timestamps[this.i]!
    return Number.isNaN(time) ? undefined : time
  }
  get latest() {
    const time = this.data.latest[this.i]!
    return Number.isNaN(time) ? undefined : time
  }
  get lineCount() { return this.data.lines[this.i]! }
  get chars() { return this.data.chars[this.i]! }
  get calls() { return this.data.calls[this.i]! }
  get failures() { return this.data.failures[this.i]! }
  get lines() { return this.data.prompts.get(this.i) ?? (this.failures ? failure : empty) }
  get fileEdits() { return this.data.edits.get(this.i) }
  get subagents() { return this.data.subagents.get(this.i) }
  get autoFold() { return this.category === 'technical' || this.category === 'diff' }
  get expandedLines() { return empty }
  get label() { return '' }
  get compactSummary() { return '' }
  get searchText() { return '' }
  get searchHaystackLower() { return '' }
}
export function scrollbackSummary(card: Card) {
  return card instanceof NavigationRow ? card : undefined
}

export function scrollbackCards(index: ScrollbackIndex, start: number, mounted: Card[]): Card[] {
  if (!start && mounted.length === index.entries.keys.length) return mounted
  let cards = navigation.get(index)
  if (!cards) {
    cards = index.entries.keys.map((_, i) => new NavigationRow(index.entries, i))
    navigation.set(index, cards)
  }
  const result = cards.slice()
  for (let i = 0; i < mounted.length; i++) result[start + i] = mounted[i]!
  linkScrollbackPositions(result, index.entries.keys, start, mounted)
  return result
}
