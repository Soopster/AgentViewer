// Spans of activity, concurrency and the calendar and hour-of-week grids.
import { localDay } from '../derive'
import type { ArchiveRecord } from '../types'
import { MIN_SPAN_MS, type Window } from './shared'

export type Span = { start: number; end: number; record: ArchiveRecord }

export function spansIn({ records, from, to }: Window): Span[] {
  const spans: Span[] = []
  for (const record of records) {
    for (const [start, end] of record.intervals) {
      const clipped = { start: Math.max(start, from), end: Math.min(Math.max(end, start + MIN_SPAN_MS), to), record }
      if (clipped.end > clipped.start) spans.push(clipped)
    }
  }
  return spans.sort((a, b) => a.start - b.start)
}

export function concurrency(spans: readonly { start: number; end: number }[]): { peak: number; at: number; activeMs: number; agentMs: number } {
  const edges = spans
    .flatMap((span) => [
      [span.start, 1],
      [span.end, -1],
    ])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let live = 0
  let peak = 0
  let at = 0
  let activeMs = 0
  let since = 0
  for (const [time, step] of edges) {
    if (live === 0 && step > 0) since = time
    live += step
    if (live > peak) {
      peak = live
      at = time
    }
    if (live === 0) activeMs += time - since
  }
  return { peak, at, activeMs, agentMs: spans.reduce((sum, span) => sum + span.end - span.start, 0) }
}

/** Weeks of days, Monday first, with month names over the column where one begins. */
export function calendar(axis: string[], values: Map<string, number>): { weeks: number[][]; months: { column: number; label: string }[]; days: string[][] } {
  const weeks: number[][] = []
  const months: { column: number; label: string }[] = []
  const days: string[][] = []
  let month = -1
  for (const day of axis.slice(-371)) {
    const date = new Date(`${day}T12:00:00`)
    const weekday = (date.getDay() + 6) % 7
    if (!weeks.length || weekday === 0) {
      weeks.push(new Array<number>(7).fill(-1))
      days.push(new Array<string>(7).fill(''))
    }
    days.at(-1)![weekday] = day
    weeks.at(-1)![weekday] = values.get(day) ?? 0
    if (date.getMonth() !== month) {
      month = date.getMonth()
      months.push({ column: weeks.length - 1, label: date.toLocaleString('en-US', { month: 'short' }) })
    }
  }
  return { weeks, months, days }
}

/** Seven weekday rows of 24 hours, filled by `add(day, hour, amount)`. */
export function weekGrid() {
  const values = Array.from({ length: 7 }, () => new Array<number>(24).fill(0))
  return {
    values,
    add: (day: string, hour: number, amount: number) => {
      values[(new Date(`${day}T12:00:00`).getDay() + 6) % 7][hour] += amount
    },
  }
}

export const spanDay = (span: Span) => localDay(span.start)
