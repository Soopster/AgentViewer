// The archive: one derived record per session, and the reports built over them
// (usage and cost, activity, quality, recent edits, secrets). Browser-safe types.
import type { AgentProvider } from '../types'

export type ArchiveReportId = 'usage' | 'dashboard' | 'activity' | 'quality' | 'edits' | 'secrets' | 'session'
export type ArchiveRange = '1d' | '7d' | '30d' | '90d' | '1y' | 'all'
export const ARCHIVE_RANGES: readonly ArchiveRange[] = ['1d', '7d', '30d', '90d', '1y', 'all']
export const RANGE_LABELS: Record<ArchiveRange, string> = { '1d': 'Today', '7d': '7 days', '30d': '30 days', '90d': '90 days', '1y': '1 year', all: 'All time' }
export const RANGE_DAYS: Record<Exclude<ArchiveRange, 'all'>, number> = { '1d': 1, '7d': 7, '30d': 30, '90d': 90, '1y': 365 }

export type ArchiveRequest = {
  report: ArchiveReportId
  /** A view id of that report; the first one when omitted. */
  view?: string
  range?: ArchiveRange
  /** A project directory to narrow to; every project when null. */
  cwd?: string | null
  provider?: AgentProvider | null
  model?: string | null
  /** A custom window of local days, YYYY-MM-DD, overriding `range`. */
  from?: string | null
  to?: string | null
  /** The session the `session` report is about. */
  session?: { provider: AgentProvider; sessionId: string } | null
  /** Values of the report's controls, by control id. */
  options?: Record<string, string>
}

export type ArchiveTone = 'good' | 'warn' | 'bad' | 'dim'

export type ArchiveRef = {
  provider: AgentProvider
  sessionId: string
  providerInstanceId?: string
  messageUuid?: string
}

type Placed = {
  /** Two neighbouring half panels share a row where there is room. */
  half?: boolean
  /** Controls drawn in this panel's header, by id. */
  controls?: string[]
}

export type ArchiveBlock = Placed &
  /** The headline cards; `strong` marks the one the page is about. */
  (
    | { kind: 'tiles'; tiles: { label: string; value: string; detail?: string; tone?: ArchiveTone; strong?: boolean }[] }
    /** A time series: columns per label, one stacked segment per series. */
    | {
        kind: 'chart'
        title: string
        unit: ArchiveUnit
        labels: string[]
        series: { name: string; color: number; values: number[] }[]
        tones?: (ArchiveTone | undefined)[]
        max?: number
        caption?: string
        empty?: string
      }
    /** Parts of a whole, as tiles sized by share with a ranked list beside them. */
    | {
        kind: 'treemap'
        title: string
        items: {
          label: string
          value: number
          text: string
          share: number
          color: number
          /** The control choice that narrows the report to this item. */ pick?: { control: string; value: string }
        }[]
        empty?: string
      }
    /** One bar divided into its parts. */
    | { kind: 'split'; title: string; parts: { label: string; value: number; tone?: ArchiveTone }[]; empty?: string }
    /** A numbered list of sessions. */
    | { kind: 'ranked'; title: string; rows: { pill: string; label: string; sub: string; middle?: string; value: string; ref?: ArchiveRef }[]; empty?: string }
    | {
        kind: 'bars'
        title: string
        rows: {
          label: string
          value: number
          text: string
          detail?: string
          tone?: ArchiveTone
          color?: number
          ref?: ArchiveRef
          /** Segments of the bar, summing to `value`. */ parts?: { label: string; value: number; color: number }[]
        }[]
        footer?: { text: string; tone?: ArchiveTone }
        empty?: string
      }
    | {
        kind: 'table'
        title: string
        columns: { label: string; align?: 'right'; grow?: boolean }[]
        rows: { cells: string[]; ref?: ArchiveRef; tone?: ArchiveTone }[]
        empty?: string
      }
    /** Days as a contribution calendar: one column per week, Monday first; -1 pads. */
    | { kind: 'calendar'; title: string; weeks: number[][]; months: { column: number; label: string }[]; days: string[][]; unit: ArchiveUnit }
    /** Hour-of-week intensity: one row per weekday, 24 columns. */
    | { kind: 'heatmap'; title: string; noun: string; rowLabels: string[]; values: number[][] }
    | { kind: 'note'; text: string; tone?: ArchiveTone }
    /** Rows that open to show what is under them. */
    | { kind: 'groups'; title: string; rows: ArchiveGroupRow[]; empty?: string }
    /** Model-written prose, as plain lines of Markdown. */
    | { kind: 'prose'; title: string; text: string }
  )

export type ArchiveGroupRow = {
  id: string
  label: string
  detail?: string
  right?: string
  tone?: ArchiveTone
  ref?: ArchiveRef
  children: { label: string; detail?: string; right?: string; tone?: ArchiveTone; ref?: ArchiveRef }[]
  /** How many more there are than `children` shows. */
  more?: number
}

export type ArchiveUnit = 'cost' | 'count' | 'minutes'

/** A choice in the report's toolbar. */
export type ArchiveControl = { id: string; label: string; value: string; options: { id: string; label: string }[] }

export type ArchiveScanStatus = {
  running: boolean
  done: number
  total: number
  /** Epoch ms of the last finished scan, null before the first. */
  finishedAt: number | null
  errors: number
}

export type ArchiveDocument = {
  report: ArchiveReportId
  view: string
  views: { id: string; label: string }[]
  title: string
  subtitle: string
  range: ArchiveRange
  /** Set when a custom window is showing. */
  window?: { from: string; to: string } | null
  controls: ArchiveControl[]
  blocks: ArchiveBlock[]
  scan: ArchiveScanStatus
}

export type ArchiveService = {
  readonly read: (request: ArchiveRequest, signal?: AbortSignal) => Promise<ArchiveDocument>
  /** Re-reads sessions that changed (every session with `full`). Resolves once the scan has started. */
  readonly rescan: (full?: boolean) => Promise<void>
  /** Asks a model about this scope and saves the answer. Spends usage. */
  readonly insight: (request: ArchiveRequest) => Promise<{ id: string }>
}

// ── Derived record ───────────────────────────────────────────────────────────

export type UsageBucket = {
  /** Local calendar day, YYYY-MM-DD. */
  day: string
  /** Epoch ms of the UTC hour, for hourly exports. */
  at?: number
  model: string
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** null when the model has no listed price. */
  cost: number | null
}

export type ArchiveTurn = { at: number; firstResponseMs: number | null; durationMs: number }
export type FrictionKind = 'tool-failures' | 'interrupt' | 'correction' | 'frustration' | 'deferral' | 'workaround' | 'gave-up'
export type ArchiveFriction = { at: number; kind: FrictionKind; text: string; uuid: string }
export type ArchiveEdit = { path: string; at: number; tool: string; uuid: string }
export type SecretConfidence = 'definite' | 'candidate'
/** A secret is stored only redacted, with a hash to tell two apart. */
export type ArchiveSecret = { rule: string; confidence: SecretConfidence; preview: string; hash: string; at: number; uuid: string; where: string }

export type ToolCategory = 'Read' | 'Edit' | 'Write' | 'Bash' | 'Grep' | 'Glob' | 'Task' | 'Tool' | 'Other'
export type ArchiveToolUse = { calls: number; errors: number; empty: number; repeats: number; recovered: number; abandoned: number }
export type ArchiveSequenceStep = { tool: string; status: 'ok' | 'error' | 'empty' | 'open'; uuid: string; input: string; ms: number }
export type ArchiveSequence = { tool: string; steps: ArchiveSequenceStep[]; ending: 'recovered' | 'abandoned' | 'open' | 'unknown' }
export type ArchiveVitals = {
  /** The transcript stops on a tool call that never answered. */ orphan?: boolean
  toolMs: number
  slowest: { name: string; ms: number; uuid: string } | null
  subagents: number
}

/** What one session did on one local day. */
export type ArchiveDay = {
  day: string
  user: number
  assistant: number
  /** System entries and tool results. */
  other: number
  output: number
  /** Characters of assistant text. */
  chars: number
  /** Messages per local hour. */
  hours: number[]
  tools: Partial<Record<ToolCategory, number>>
  skills: Record<string, number>
}

export type ArchiveRecord = {
  /** From an imported history: there is no live session to open. */
  imported?: boolean
  /** The other machine it was read from; unset for this one. */
  machine?: string
  /** From each subagent's start to its result. */
  subagentRuns: [number, number][]
  key: string
  provider: AgentProvider
  providerInstanceId?: string
  sessionId: string
  title: string
  cwd: string | null
  /** The store's modification time this record was derived from. */
  modified: number
  startedAt: number | null
  endedAt: number | null
  prompts: number
  /** The first thing a person typed, redacted; matched against custom automated patterns. */
  opening?: string
  replies: number
  /** Sorted, non-overlapping [start, end] spans of activity. */
  intervals: [number, number][]
  usage: UsageBucket[]
  tools: Record<string, ArchiveToolUse>
  days: ArchiveDay[]
  sequences: ArchiveSequence[]
  vitals: ArchiveVitals
  skills: Record<string, number>
  turns: ArchiveTurn[]
  health: {
    score: number | null
    grade: string
    basis: string[]
    outcome: string
    archetype: string
    penalties: Record<string, number>
    compactions: number
    midTaskCompactions: number
  }
  friction: ArchiveFriction[]
  edits: ArchiveEdit[]
  secrets: ArchiveSecret[]
}
