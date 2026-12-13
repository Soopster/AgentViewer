import type { Moment, Timeline, Range } from '../../lib/plugins/timeMachine'
import type { ProofRun } from '../../lib/plugins/proof'

export const tabs = ['Overview', 'Changes', 'Context', 'Checks'] as const
export const zooms = ['Hour', 'Day', 'Week', 'All'] as const
export const speeds = [0.5, 1, 2, 4]
export const questions = [
  'Explain what changed',
  'Investigate a regression',
  'Explain the selected file',
  'Review unintended changes',
  'Recover previous behaviour',
]
export const help =
  '←/→ Step  ↑/↓ Browse  Space Play  Home/End First/latest  +/− Zoom  A/B Pin  C Compare  O Session  W Branch  / Search  F Filter  L Live  ? Help  Esc Back'
export const stamp = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
export const kind = (m: Moment) => (m.kind === 'turn' ? m.turn?.provider || 'Turn' : m.kind === 'now' ? 'Now' : 'Git')
export const short = (m: Moment) => kind(m) + ' · ' + m.sha.slice(0, 8)
export const failed = (r: ProofRun) => r.results.some((x) => ['failed', 'timeout', 'interrupted'].includes(x.status))
export function interval(data: Timeline, m: Moment): Range | null {
  if (m.kind !== 'turn') return { a: m.parent || 'empty', b: m.sha }
  // Legacy refs can share an incorrect worktree stamp. Their own parent is
  // still an exact base for showing what was dirty before the prompt.
  if (!m.turn?.checkoutVerified) return { a: m.parent || 'empty', b: m.sha }
  const next = data.moments
    .slice(0, data.moments.indexOf(m))
    .reverse()
    .find((x) => x.turn?.checkoutVerified || x.kind === 'now')
  return next ? { a: m.sha, b: next.sha } : null
}
export function between(runs: ProofRun[], start: number, end: number) {
  return runs.filter((r) => r.createdAt >= Math.min(start, end) && r.createdAt < Math.max(start, end))
}
export function markers(list: Moment[], width: number, zoom: number, selected: Moment, runs: ProofRun[]) {
  const span = [3600000, 86400000, 604800000, Infinity][zoom]
  const latest = list[0]?.at ?? selected.at
  const end = Math.min(latest, selected.at + span / 2)
  const start = Math.max(list.at(-1)?.at ?? end, end - span)
  const cells = Array.from({ length: width }, () => ({ items: [] as Moment[], runs: [] as ProofRun[] }))
  const pos = (at: number) => Math.round(((at - start) / Math.max(1, end - start)) * (width - 1))
  for (const x of list) if (x.at >= start && x.at <= end) cells[pos(x.at)]?.items.push(x)
  for (const r of runs) if (r.createdAt >= start && r.createdAt <= end) cells[pos(r.createdAt)]?.runs.push(r)
  return { cells, start, end }
}
export function glyph(m: Moment | undefined, n: number) {
  return n > 1 ? '◆' : m?.kind === 'now' ? '◉' : m?.kind === 'commit' ? '■' : m ? '●' : '─'
}
