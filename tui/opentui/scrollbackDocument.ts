import { linkScrollbackPositions } from './scrollbackPositions'
import type { TuiTranscriptCard as Card } from '../format'
import { mergeFileEditStats } from '../../lib/turnEditStats'
import { isStreamGhostCard, visibleTranscriptContent, streamGroupKey } from './app/streamGhost'
import { mergeSubagentRun } from './app/subagentCards'
import { latestTaskStrip, type TaskStripState } from './app/todoStripModel'
import { canonicalToolName } from '../format/tools'
import type { PageRow } from './transcriptPages'

export type ScrollbackView = import('../../lib/transcriptVisibility').TranscriptVisibility & { showThinking: boolean; showSubagents: boolean }
// Only the navigation fields cross the worker boundary for offscreen rows.
// Keep prompt previews for sticky headers and the outline, never reply bodies.
// Use contiguous numeric columns for height and activity scans. A pane
// holds one directory, independent of how many ranges it subsequently reads.
const roles: Card['role'][] = ['user', 'assistant', 'system']
const categories: Card['category'][] = ['conversation', 'technical', 'diff', 'system', 'insight']

// Pick the smallest lossless column once the final group count is known.
// subarray alone would keep the entire source-sized backing buffer alive.
type Counts = Uint8Array | Uint16Array | Uint32Array
function counts(values: Uint32Array, size: number): Counts {
  const used = values.subarray(0, size)
  let max = 0
  for (const value of used) max = Math.max(max, value)
  if (max <= 255) return new Uint8Array(used)
  if (max <= 65535) return new Uint16Array(used)
  return size === values.length ? values : used.slice()
}

// Most sessions span less than 49 days. Reserve zero for an absent timestamp.
// Older archives and fractional timestamps keep the original double values.
function times(values: Float64Array, size: number) {
  const used = values.subarray(0, size)
  let min = Infinity,
    max = -Infinity
  for (const value of used) {
    if (Number.isNaN(value)) continue
    if (!Number.isSafeInteger(value)) return { values: used.slice(), base: null }
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  if (max - min < 0xffffffff) {
    const offsets = new Uint32Array(size)
    for (let i = 0; i < size; i++) {
      const value = used[i]!
      if (!Number.isNaN(value)) offsets[i] = value - min + 1
    }
    return { values: offsets, base: Number.isFinite(min) ? min : 0 }
  }
  return { values: size === values.length ? values : used.slice(), base: null }
}

function timeAt(column: ReturnType<typeof times>, i: number) {
  const value = column.values[i]!
  if (column.base === null) return Number.isNaN(value) ? undefined : value
  return value ? column.base + (value - 1) : undefined
}

function allocateEntries(length: number) {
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
function compact(entries: ReturnType<typeof allocateEntries>, size: number) {
  entries.keys.length = size
  return {
    ...entries,
    kinds: size === entries.kinds.length ? entries.kinds : entries.kinds.slice(0, size),
    timestamps: times(entries.timestamps, size),
    latest: times(entries.latest, size),
    lines: counts(entries.lines, size),
    chars: counts(entries.chars, size),
    calls: counts(entries.calls, size),
    failures: counts(entries.failures, size),
  }
}

export function scrollbackEntries(length: number) {
  return compact(allocateEntries(length), length)
}
type Entries = ReturnType<typeof compact>
export type ScrollbackIndex = { id: string; entries: Entries; task: TaskStripState | null }

// Subagent runs span filtered rows. Only a run that actually merges
// needs all of its cards hydrated.
function* visibleRows(input: Iterable<PageRow>, view: ScrollbackView, hydrate: (row: PageRow) => Card) {
  let agents: PageRow[] = []
  const merge = () => (agents.length === 1 ? agents[0]! : { card: mergeSubagentRun(agents.map(hydrate)) })
  for (const row of input) {
    const { card } = row
    if (card.category === 'system' || !visibleTranscriptContent(card, view)) continue
    if (card.subagents) {
      agents.push(row)
      continue
    }
    if (agents.length) {
      yield merge()
      agents = []
    }
    yield row
  }
  if (agents.length) yield merge()
}

// Same order as projectTranscriptCards: filter, coalesce subagents, drop
// ghosts, THEN group tools. A tool run never straddles a page boundary.
export function* scrollbackGroups(input: Iterable<PageRow>, view: ScrollbackView, hydrate: (row: PageRow) => Card) {
  let tools: PageRow[] = []
  for (const row of visibleRows(input, view, hydrate)) {
    // Most deferred tools already have visible preview lines.
    if (isStreamGhostCard(row.card) && (!row.blocks || isStreamGhostCard(hydrate(row)))) continue
    if (row.card.category === 'technical') {
      tools.push(row)
      continue
    }
    if (tools.length) {
      yield tools
      tools = []
    }
    yield [row]
  }
  if (tools.length) yield tools
}

// The source length bounds the number of groups. Trim the columns before
// serialization so neither the wire nor the reader pays for filtered rows.
export function indexScrollback(length: number, hydrate: (row: PageRow) => Card) {
  const entries = allocateEntries(length)
  let size = 0
  let task: TaskStripState | null = null
  function append(rows: PageRow[]) {
    const i = size++
    const first = rows[0]!.card
    const count = rows.length
    let failures = 0
    let latest = first.timestampMs
    for (const row of rows) {
      const card = row.card
      if (card.lines[0]?.text.startsWith('tool TodoWrite') || card.toolNames?.some((name) => canonicalToolName(name) === 'TodoWrite')) {
        task = latestTaskStrip([row.blocks ? hydrate(row) : card])
      }
      if (card.lines.some((line) => line.tone === 'result_error')) failures++
      if (card.timestampMs != null && (latest == null || latest < card.timestampMs)) latest = card.timestampMs
    }
    entries.keys[i] = count === 1 ? first.key : streamGroupKey(first.key, rows[count - 1]!.card.key, count)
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
    const edits = count === 1 ? first.fileEdits : mergeFileEditStats(rows.map((row) => row.card.fileEdits))
    if (edits?.length) entries.edits.set(i, edits)
    if (first.subagents) entries.subagents.set(i, first.subagents)
  }
  function finish(): ScrollbackIndex {
    return { id: crypto.randomUUID(), entries: compact(entries, size), task }
  }
  return { append, finish }
}

const navigation = new WeakMap<ScrollbackIndex, Card[]>()
const empty: Card['lines'] = []
const failure: Card['lines'] = [{ text: '', tone: 'result_error' }]
// Navigation and measurement share the worker's columns. No per-row
// metadata copy or WeakMap summary. Only hydrated cards reach the body renderer.
class NavigationRow implements Card {
  constructor(
    private readonly data: Entries,
    private readonly i: number,
  ) {}
  get key() {
    return this.data.keys[this.i]!
  }
  get role() {
    return roles[this.data.kinds[this.i]! % roles.length]!
  }
  get category() {
    return categories[Math.floor(this.data.kinds[this.i]! / roles.length)]!
  }
  get timestampMs() {
    return timeAt(this.data.timestamps, this.i)
  }
  get latest() {
    return timeAt(this.data.latest, this.i)
  }
  get lineCount() {
    return this.data.lines[this.i]!
  }
  get chars() {
    return this.data.chars[this.i]!
  }
  get calls() {
    return this.data.calls[this.i]!
  }
  get failures() {
    return this.data.failures[this.i]!
  }
  get lines() {
    return this.data.prompts.get(this.i) ?? (this.failures ? failure : empty)
  }
  get fileEdits() {
    return this.data.edits.get(this.i)
  }
  get subagents() {
    return this.data.subagents.get(this.i)
  }
  get autoFold() {
    return this.category === 'technical' || this.category === 'diff'
  }
  get expandedLines() {
    return empty
  }
  get label() {
    return ''
  }
  get compactSummary() {
    return ''
  }
  get searchText() {
    return ''
  }
  get searchHaystackLower() {
    return ''
  }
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
