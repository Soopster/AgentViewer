// Labels both Cost of code views draw: money, the kept share, the order, and
// the coverage note that says what could not be priced. Pure.
import type { LineCostReport } from './model'

export type LineCostSort = 'spent' | 'discarded' | 'rewrites'
export const SORT_LABELS: Record<LineCostSort, string> = { spent: 'most spent', discarded: 'most thrown away', rewrites: 'most rewrites' }

export function costLabel(value: number): string {
  if (value <= 0) return '$0'
  if (value < 0.01) return '<$0.01'
  if (value < 100) return `$${value.toFixed(2)}`
  return `$${Math.round(value).toLocaleString('en-US')}`
}

export function keptShare(surviving: number, spent: number): string {
  if (spent <= 0) return '—'
  return `${Math.round((surviving / spent) * 100)}%`
}

export function sortFileCosts<T extends { spent: number; discarded: number; rewrites: number; path: string }>(items: T[], sort: LineCostSort): T[] {
  return [...items].sort((a, b) => b[sort] - a[sort] || b.spent - a.spent || a.path.localeCompare(b.path))
}

const PROVIDER_NAMES: Record<string, string> = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode', copilot: 'Copilot', pi: 'Pi' }

/**
 * What the totals leave out, in one line: providers whose turns carry no usage
 * (their edits are unpriced, not free) and files past the read cap.
 */
export function coverageNote(report: LineCostReport): string {
  const parts: string[] = []
  for (const entry of report.coverage) {
    if (entry.turns === 0 || entry.pricedTurns === entry.turns) continue
    const name = PROVIDER_NAMES[entry.provider] ?? entry.provider
    parts.push(
      entry.pricedTurns === 0 ? `${name} records no usage (${entry.turns} turns unpriced)` : `${name} ${entry.pricedTurns}/${entry.turns} turns priced`,
    )
  }
  if (report.totals.unpricedEdits > 0) parts.push(`${report.totals.unpricedEdits} of ${report.totals.edits} edits unpriced, not free`)
  if (report.truncatedFiles > 0) parts.push(`${report.truncatedFiles} more files not read`)
  return parts.length ? parts.join(' · ') : `${report.sessions} sessions · every turn priced`
}

/** One file's cost in one phrase, for a header: "$4.20 spent · 85% kept · 3 rewrites". */
export function fileCostSummary(file: { spent: number; surviving: number; rewrites: number; edits: number; unpricedEdits: number }): string {
  if (file.spent <= 0 && file.unpricedEdits > 0) return 'cost: usage not recorded'
  const parts = [`${costLabel(file.spent)} spent`, `${keptShare(file.surviving, file.spent)} kept`]
  if (file.rewrites > 0) parts.push(`${file.rewrites} rewrite${file.rewrites === 1 ? '' : 's'}`)
  if (file.unpricedEdits > 0) parts.push(`${file.unpricedEdits} of ${file.edits} edits unpriced`)
  return parts.join(' · ')
}
