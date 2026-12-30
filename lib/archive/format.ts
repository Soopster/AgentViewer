// A report as markdown (copy, CLI, agent tools) and the cells both renderers share.
import { fmtCost, fmtDuration, fmtNum } from '../analytics'
import { RANGE_LABELS, type ArchiveBlock, type ArchiveDocument, type ArchiveUnit } from './types'

export function formatUnit(unit: ArchiveUnit, value: number): string {
  return unit === 'cost' ? fmtCost(value) : unit === 'minutes' ? fmtDuration(value * 60_000) : fmtNum(value)
}

const cell = (value: string) => value.replace(/\|/g, '\\|').replace(/\n/g, ' ')

function blockMarkdown(block: ArchiveBlock, limit: number): string[] {
  if (block.kind === 'tiles') return block.tiles.map((tile) => `- **${tile.label}:** ${tile.value}${tile.detail ? ` (${tile.detail})` : ''}`)
  if (block.kind === 'note') return [block.text]
  if (block.kind === 'heatmap') {
    const busiest = block.values
      .flatMap((row, day) => row.map((value, hour) => ({ value, day, hour })))
      .filter((entry) => entry.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 3)
    return [
      `## ${block.title}`,
      '',
      busiest.length
        ? `Busiest: ${busiest.map((entry) => `${block.rowLabels[entry.day]} ${String(entry.hour).padStart(2, '0')}:00`).join(', ')}`
        : 'No activity.',
    ]
  }
  const heading = [`## ${block.title}`, '']
  if (block.kind === 'prose') return [...heading, block.text]
  if (block.kind === 'groups') {
    if (!block.rows.length) return [...heading, block.empty ?? 'Nothing to show.']
    return [
      ...heading,
      ...block.rows
        .slice(0, limit)
        .flatMap((row) => [
          `- ${row.label}${row.right ? ` — ${row.right}` : ''}${row.detail ? ` (${row.detail})` : ''}`,
          ...row.children.slice(0, 3).map((child) => `  - ${child.label}${child.right ? ` — ${child.right}` : ''}${child.detail ? ` (${child.detail})` : ''}`),
        ]),
      ...(block.rows.length > limit ? ['', `…and ${block.rows.length - limit} more.`] : []),
    ]
  }
  if (block.kind === 'calendar') {
    const days = block.weeks.flat().filter((value) => value > 0)
    return [...heading, `${days.length} active days.`]
  }
  if (block.kind === 'chart') {
    const totals = block.labels.map((_, column) => block.series.reduce((sum, series) => sum + series.values[column], 0))
    const peak = totals.reduce((best, value, column) => (value > totals[best] ? column : best), 0)
    if (!totals[peak]) return [...heading, block.empty ?? 'Nothing to show.']
    const summed = block.max === undefined && block.title !== 'Concurrency'
    return [
      ...heading,
      `Peak ${formatUnit(block.unit, totals[peak])} on ${block.labels[peak]}.`,
      ...(summed
        ? block.series.map(
            (series) =>
              `- ${series.name}: ${formatUnit(
                block.unit,
                series.values.reduce((a, b) => a + b, 0),
              )}`,
          )
        : []),
    ]
  }
  if (block.kind === 'treemap')
    return [
      ...heading,
      ...(block.items.length
        ? block.items.slice(0, limit).map((item, index) => `${index + 1}. ${item.label}: ${item.text} (${(item.share * 100).toFixed(1)}%)`)
        : [block.empty ?? 'Nothing to show.']),
    ]
  if (block.kind === 'split')
    return [...heading, block.parts.length ? block.parts.map((part) => `${part.label} ${part.value}`).join(' · ') : (block.empty ?? 'Nothing to show.')]
  if (block.kind === 'ranked')
    return [
      ...heading,
      ...(block.rows.length
        ? block.rows
            .slice(0, limit)
            .map((row, index) => `${index + 1}. [${row.pill}] ${row.label} — ${row.value}${row.middle ? `, ${row.middle} tokens` : ''} (${row.sub})`)
        : [block.empty ?? 'Nothing to show.']),
    ]
  if (!block.rows.length) return [...heading, block.empty ?? 'Nothing to show.']
  const more = block.rows.length > limit ? [``, `…and ${block.rows.length - limit} more.`] : []
  if (block.kind === 'bars')
    return [
      ...heading,
      ...block.rows.slice(0, limit).map((row) => `- ${row.label}: ${row.text}${row.detail ? ` — ${row.detail}` : ''}`),
      ...more,
      ...(block.footer ? ['', block.footer.text] : []),
    ]
  return [
    ...heading,
    `| ${block.columns.map((column) => column.label).join(' | ')} |`,
    `| ${block.columns.map((column) => (column.align === 'right' ? '---:' : '---')).join(' | ')} |`,
    ...block.rows.slice(0, limit).map((row) => `| ${row.cells.map(cell).join(' | ')} |`),
    ...more,
  ]
}

const csvCell = (value: string | number) => {
  const text = String(value)
  // A leading = + - @ would run as a formula in a spreadsheet.
  const safe = typeof value === 'string' && /^[=+@\t]|^-(?![\d$])/.test(text) ? `'${text}` : text
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

/** Every panel's numbers, one section after another. */
export function reportCsv(documents: ArchiveDocument | ArchiveDocument[]): string {
  const out: (string | number)[][] = []
  const section = (title: string, rows: (string | number)[][]) => {
    if (rows.length > 1) out.push([title], ...rows, [])
  }
  for (const document of [documents].flat()) {
    for (const block of document.blocks) {
      if (block.kind === 'tiles')
        section('Summary', [['Measure', 'Value', 'Detail'], ...block.tiles.map((tile) => [tile.label, tile.value, tile.detail ?? ''])])
      else if (block.kind === 'chart')
        section(block.title, [
          ['When', ...block.series.map((series) => series.name)],
          ...block.labels.map((label, column) => [label, ...block.series.map((series) => series.values[column])]),
        ])
      else if (block.kind === 'table') section(block.title, [block.columns.map((column) => column.label), ...block.rows.map((row) => row.cells)])
      else if (block.kind === 'bars') section(block.title, [['Name', 'Value', 'Detail'], ...block.rows.map((row) => [row.label, row.value, row.detail ?? ''])])
      else if (block.kind === 'treemap')
        section(block.title, [['Name', 'Value', 'Share'], ...block.items.map((item) => [item.label, item.text, item.share.toFixed(4)])])
      else if (block.kind === 'split') section(block.title, [['Name', 'Value'], ...block.parts.map((part) => [part.label, part.value])])
      else if (block.kind === 'ranked')
        section(block.title, [['Name', 'Agent', 'Detail', 'Value'], ...block.rows.map((row) => [row.label, row.pill, row.sub, row.value])])
      else if (block.kind === 'calendar')
        section(block.title, [
          ['Day', 'Value'],
          ...block.weeks.flatMap((week, at) => week.flatMap((value, day) => (value >= 0 ? [[block.days[at][day], value]] : []))),
        ])
      else if (block.kind === 'heatmap')
        section(block.title, [['Day', ...Array.from({ length: 24 }, (_, hour) => hour)], ...block.values.map((row, day) => [block.rowLabels[day], ...row])])
      else if (block.kind === 'groups')
        section(block.title, [['Name', 'Value', 'Detail'], ...block.rows.map((row) => [row.label, row.right ?? '', row.detail ?? ''])])
    }
  }
  return out.map((row) => row.map(csvCell).join(',')).join('\n') + '\n'
}

export function reportMarkdown(document: ArchiveDocument, limit = 40): string {
  const view = document.views.find((entry) => entry.id === document.view)?.label
  const lines = [
    `# ${document.title}${view ? ` — ${view}` : ''}`,
    '',
    `${document.subtitle}${document.report === 'session' ? '' : ` · ${document.window ? `${document.window.from} to ${document.window.to}` : RANGE_LABELS[document.range]}`}`,
    '',
  ]
  for (const block of document.blocks) lines.push(...blockMarkdown(block, limit), '')
  return lines.join('\n').trimEnd() + '\n'
}

/** One line about the scan, for a footer. */
export function scanLabel(document: Pick<ArchiveDocument, 'scan'>): string {
  const { running, done, total, finishedAt, errors } = document.scan
  if (running) return total ? `Reading sessions ${done}/${total}…` : 'Listing sessions…'
  if (!finishedAt) return 'Not scanned yet'
  return `Scanned ${new Date(finishedAt).toTimeString().slice(0, 5)}${errors ? ` · ${errors} unreadable` : ''}`
}

const SPARKS = ' ░▒▓█'

/** A heatmap cell's shade, relative to the busiest hour. */
export function heatShade(value: number, max: number): string {
  if (value <= 0 || max <= 0) return '·'
  return SPARKS[Math.max(1, Math.ceil((value / max) * (SPARKS.length - 1)))]
}
