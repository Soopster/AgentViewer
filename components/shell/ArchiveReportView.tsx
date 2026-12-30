'use client'

// The Web view of an archive report, shared by the plugins that read one.
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { seriesColor, setColorBlindSafe } from '@/lib/archive/colors'
import { formatUnit, reportCsv, reportMarkdown, scanLabel } from '@/lib/archive/format'
import { squarify } from '@/lib/archive/treemap'
import {
  ARCHIVE_RANGES,
  RANGE_LABELS,
  type ArchiveGroupRow,
  type ArchiveBlock,
  type ArchiveControl,
  type ArchiveDocument,
  type ArchiveRange,
  type ArchiveRef,
  type ArchiveReportId,
  type ArchiveRequest,
  type ArchiveTone,
} from '@/lib/archive/types'
import type { WebPluginViewProps } from './pluginTypes'

const SCAN_POLL_MS = 1_500
const TONES: Record<ArchiveTone, string> = {
  good: 'var(--green, #3fb950)',
  warn: 'var(--yellow, #d29922)',
  bad: 'var(--red, #f85149)',
  dim: 'var(--text-3, var(--text-2))',
}
const CELL: React.CSSProperties = { padding: '4px 8px', verticalAlign: 'top', fontVariantNumeric: 'tabular-nums' }
const BUTTON: React.CSSProperties = {
  fontSize: 12,
  padding: '3px 10px',
  borderRadius: 999,
  cursor: 'pointer',
  border: '1px solid var(--border)',
  background: 'transparent',
  color: 'var(--text-2)',
}

const PANEL: React.CSSProperties = {
  border: '1px solid var(--border)',
  borderRadius: 8,
  padding: '12px 14px',
  background: 'var(--surface-2, var(--surface))',
  minWidth: 0,
}
const SEGMENT: React.CSSProperties = {
  fontSize: 12,
  padding: '3px 10px',
  cursor: 'pointer',
  border: 'none',
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--text-2)',
}
const SEGMENT_ON: React.CSSProperties = { ...SEGMENT, background: 'var(--surface-3)', color: 'var(--text)', fontWeight: 600 }
const MUTED: React.CSSProperties = { color: 'var(--text-2)' }

function Segments({
  options,
  value,
  onSelect,
  label,
}: {
  options: { id: string; label: string }[]
  value: string
  onSelect: (id: string) => void
  label: string
}) {
  return (
    <div role="group" aria-label={label} style={{ display: 'inline-flex', gap: 2, padding: 2, border: '1px solid var(--border)', borderRadius: 8 }}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === value}
          onClick={() => onSelect(option.id)}
          style={option.id === value ? SEGMENT_ON : SEGMENT}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** Controls a panel carries in its header, put there by the view that holds their state. */
const PanelControls = createContext<React.ReactNode>(null)

function Panel({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  const controls = useContext(PanelControls)
  return (
    <section style={PANEL}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
        <h3 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>{title}</h3>
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' }}>
          {controls}
          {actions}
        </span>
      </div>
      {children}
    </section>
  )
}

const Empty = ({ text }: { text?: string }) => <p style={{ margin: 0, fontSize: 12, ...MUTED }}>{text ?? 'Nothing to show.'}</p>

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 12, ...MUTED, marginBottom: 6 }}>
      {items.map((item, at) => (
        <span key={`${item.label}:${at}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, background: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  )
}

const CHART_WIDTH = 1000
const CHART_HEIGHT = 180

function Chart({ block }: { block: Extract<ArchiveBlock, { kind: 'chart' }> }) {
  const stackable = block.max === undefined && block.title !== 'Concurrency'
  const [style, setStyle] = useState(stackable ? 'area' : 'bars')
  const [hover, setHover] = useState<number | null>(null)
  const totals = block.labels.map((_, column) => block.series.reduce((sum, series) => sum + series.values[column], 0))
  // Lines are not stacked, so the scale is the largest single series.
  const max = block.max ?? Math.max(0, ...(style === 'lines' ? block.series.flatMap((series) => series.values) : totals))
  const count = block.labels.length
  const slot = CHART_WIDTH / Math.max(count, 1)
  const y = (value: number) => CHART_HEIGHT - (max ? (value / max) * (CHART_HEIGHT - 6) : 0)
  const below = block.labels.map(() => 0)
  const layers = block.series.map((series) => {
    const base = [...below]
    series.values.forEach((value, column) => {
      below[column] += value
    })
    return { series, base, top: [...below] }
  })
  const actions =
    stackable && count > 1 ? (
      <Segments
        label="Chart style"
        value={style}
        onSelect={setStyle}
        options={[
          { id: 'area', label: 'Area' },
          { id: 'lines', label: 'Lines' },
          { id: 'bars', label: 'Bars' },
        ]}
      />
    ) : undefined
  return (
    <Panel title={block.title} actions={actions}>
      {!max || !block.series.length ? (
        <Empty text={block.empty} />
      ) : (
        <>
          {block.series.length > 1 ? <Legend items={block.series.map((series) => ({ label: series.name, color: seriesColor(series.color) }))} /> : null}
          <div style={{ display: 'flex', gap: 8 }}>
            <div
              style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', fontSize: 10, textAlign: 'right', minWidth: 44, ...MUTED }}
            >
              <span>{formatUnit(block.unit, max)}</span>
              <span>{formatUnit(block.unit, max / 2)}</span>
              <span>0</span>
            </div>
            <svg
              viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={block.title}
              style={{ flex: 1, height: CHART_HEIGHT, minWidth: 0 }}
              onMouseLeave={() => setHover(null)}
            >
              {[0, 0.5, 1].map((part) => (
                <line
                  key={part}
                  x1="0"
                  x2={CHART_WIDTH}
                  y1={y(max * part)}
                  y2={y(max * part)}
                  stroke="var(--border)"
                  strokeDasharray="3 4"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {style === 'lines' && count > 1
                ? block.series.map((series, at) => (
                    <polyline
                      key={`${series.name}:${at}`}
                      fill="none"
                      stroke={seriesColor(series.color)}
                      strokeWidth={2}
                      vectorEffect="non-scaling-stroke"
                      points={series.values.map((value, column) => `${(column + 0.5) * slot},${y(value)}`).join(' ')}
                    />
                  ))
                : style === 'area' && count > 1
                  ? layers.map(({ series, base, top }, at) => (
                      <path
                        key={`${series.name}:${at}`}
                        fill={seriesColor(series.color)}
                        fillOpacity={0.9}
                        d={`M${top.map((value, column) => `${(column + 0.5) * slot},${y(value)}`).join(' L')} L${base
                          .map((value, column) => `${(column + 0.5) * slot},${y(value)}`)
                          .reverse()
                          .join(' L')} Z`}
                      />
                    ))
                  : layers.map(({ series, base, top }) =>
                      top.map((value, column) =>
                        series.values[column] > 0 ? (
                          <rect
                            key={`${series.name}-${column}`}
                            x={column * slot + slot * 0.15}
                            width={slot * 0.7}
                            y={y(value)}
                            height={Math.max(y(base[column]) - y(value), 1)}
                            fill={block.tones?.[column] ? TONES[block.tones[column]!] : seriesColor(series.color)}
                          />
                        ) : null,
                      ),
                    )}
              {block.labels.map((label, column) => (
                <rect
                  key={label + column}
                  x={column * slot}
                  y="0"
                  width={slot}
                  height={CHART_HEIGHT}
                  fill={hover === column ? 'var(--text)' : 'transparent'}
                  fillOpacity={0.07}
                  onMouseEnter={() => setHover(column)}
                />
              ))}
            </svg>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, marginLeft: 52, ...MUTED }}>
            <span>{block.labels[0]}</span>
            <span>{block.labels.at(-1)}</span>
          </div>
          <div style={{ fontSize: 11, minHeight: 16, ...MUTED }}>
            {hover !== null
              ? `${block.labels[hover]} · ${formatUnit(block.unit, totals[hover])}${
                  block.series.length > 1
                    ? ` · ${block.series
                        .filter((series) => series.values[hover] > 0)
                        .map((series) => `${series.name} ${formatUnit(block.unit, series.values[hover])}`)
                        .join(', ')}`
                    : ''
                }`
              : block.caption}
          </div>
        </>
      )}
    </Panel>
  )
}

function Treemap({ block, pick }: { block: Extract<ArchiveBlock, { kind: 'treemap' }>; pick: (control: string, value: string) => void }) {
  const [mode, setMode] = useState('treemap')
  const rects = squarify(
    block.items.map((item) => item.value),
    1000,
    260,
  )
  const choose = (item: (typeof block.items)[number]) =>
    item.pick
      ? {
          role: 'button',
          tabIndex: 0,
          onClick: () => pick(item.pick!.control, item.pick!.value),
          onKeyDown: (event: React.KeyboardEvent) => {
            if (event.key === 'Enter') pick(item.pick!.control, item.pick!.value)
          },
        }
      : {}
  return (
    <Panel
      title={block.title}
      actions={
        <Segments
          label="Attribution style"
          value={mode}
          onSelect={setMode}
          options={[
            { id: 'treemap', label: 'Treemap' },
            { id: 'list', label: 'List' },
          ]}
        />
      }
    >
      {!block.items.length ? (
        <Empty text={block.empty} />
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          {mode === 'treemap' ? (
            <div style={{ position: 'relative', flex: '3 1 380px', height: 260 }}>
              {rects.map((rect) => {
                const item = block.items[rect.index]
                return (
                  <div
                    key={rect.index}
                    {...choose(item)}
                    title={`${item.label} · ${item.text} · ${(item.share * 100).toFixed(1)}%${item.pick ? ' · click to filter' : ''}`}
                    style={{
                      cursor: item.pick ? 'pointer' : 'default',
                      position: 'absolute',
                      left: `${rect.x / 10}%`,
                      top: rect.y,
                      width: `calc(${rect.width / 10}% - 2px)`,
                      height: Math.max(rect.height - 2, 1),
                      background: seriesColor(item.color),
                      borderRadius: 3,
                      color: '#fff',
                      padding: rect.width > 80 && rect.height > 34 ? '4px 6px' : 0,
                      overflow: 'hidden',
                      fontSize: 11,
                      lineHeight: 1.35,
                    }}
                  >
                    {rect.width > 80 && rect.height > 34 ? (
                      <>
                        <strong style={{ fontSize: 13 }}>{item.label}</strong>
                        <br />
                        {item.text}
                        <br />
                        {(item.share * 100).toFixed(1)}%
                      </>
                    ) : null}
                  </div>
                )
              })}
            </div>
          ) : null}
          <ol style={{ flex: '1 1 220px', margin: 0, padding: 0, listStyle: 'none', fontSize: 12, maxHeight: 260, overflow: 'auto' }}>
            {block.items.map((item, index) => (
              <li
                key={`${item.label}:${index}`}
                {...choose(item)}
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', cursor: item.pick ? 'pointer' : 'default' }}
              >
                <span style={{ width: 18, textAlign: 'right', ...MUTED }}>{index + 1}</span>
                <span style={{ width: 8, height: 8, borderRadius: 4, background: seriesColor(item.color) }} />
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
                <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{item.text}</strong>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Panel>
  )
}

function Groups({ rows, empty, open }: { rows: ArchiveGroupRow[]; empty?: string; open: (ref: ArchiveRef) => void }) {
  if (!rows.length) return <Empty text={empty} />
  const line: React.CSSProperties = { display: 'flex', gap: 10, alignItems: 'baseline', padding: '5px 0', fontSize: 12 }
  const grow: React.CSSProperties = { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
  const link: React.CSSProperties = { border: 'none', background: 'none', padding: 0, color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer' }
  return (
    <div>
      {rows.map((row) => (
        <details key={row.id} style={{ borderTop: '1px solid var(--border)' }}>
          <summary style={{ ...line, cursor: 'pointer' }}>
            <span style={grow} title={row.label}>
              {row.label}
            </span>
            {row.detail ? <span style={MUTED}>{row.detail}</span> : null}
            <strong style={{ color: row.tone ? TONES[row.tone] : undefined, whiteSpace: 'nowrap' }}>{row.right}</strong>
          </summary>
          <div style={{ paddingLeft: 18, paddingBottom: 6 }}>
            {row.children.map((child, index) => (
              <div key={index} style={{ ...line, padding: '2px 0', color: child.tone ? TONES[child.tone] : undefined }}>
                <button type="button" disabled={!child.ref} onClick={() => open(child.ref!)} style={{ ...link, ...grow }} title={child.label}>
                  {child.label}
                </button>
                <span style={MUTED}>{child.detail}</span>
                <span style={{ ...MUTED, whiteSpace: 'nowrap' }}>{child.right}</span>
              </div>
            ))}
            {row.more ? <div style={{ fontSize: 11, ...MUTED }}>…{row.more} more</div> : null}
          </div>
        </details>
      ))}
    </div>
  )
}

/** Headings, bullets and paragraphs: enough for a short model-written note. */
function Prose({ text }: { text: string }) {
  return (
    <div style={{ fontSize: 13, lineHeight: 1.55, maxWidth: 760 }}>
      {text.split('\n').map((part, index) =>
        /^#{1,4} /.test(part) ? (
          <h4 key={index} style={{ margin: '12px 0 4px' }}>
            {part.replace(/^#+ /, '')}
          </h4>
        ) : part.trim() ? (
          <p key={index} style={{ margin: '4px 0', paddingLeft: /^\s*([-*]|\d+\.) /.test(part) ? 14 : 0 }}>
            {part.replaceAll('**', '')}
          </p>
        ) : null,
      )}
    </div>
  )
}

function Block({
  block,
  open,
  pickDay,
  pick,
}: {
  block: ArchiveBlock
  open: (ref: ArchiveRef) => void
  pickDay: (day: string) => void
  pick: (control: string, value: string) => void
}) {
  if (block.kind === 'prose')
    return (
      <Panel title={block.title}>
        <Prose text={block.text} />
      </Panel>
    )
  if (block.kind === 'groups')
    return (
      <Panel title={block.title}>
        <Groups rows={block.rows} empty={block.empty} open={open} />
      </Panel>
    )
  if (block.kind === 'tiles') {
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
        {block.tiles.map((tile, at) => (
          <div
            key={`${tile.label}:${at}`}
            style={{ ...PANEL, padding: '8px 10px', ...(tile.strong ? { background: 'var(--surface-3)', borderColor: 'var(--border-2)' } : {}) }}
          >
            <div style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: tile.tone ? TONES[tile.tone] : 'var(--text)' }}>
              {tile.value}
            </div>
            <div style={{ fontSize: 11, ...MUTED }}>{tile.label}</div>
            {tile.detail ? <div style={{ fontSize: 10, ...MUTED }}>{tile.detail}</div> : null}
          </div>
        ))}
      </div>
    )
  }
  if (block.kind === 'note') return <p style={{ margin: 0, fontSize: 12, color: block.tone ? TONES[block.tone] : 'var(--text-2)' }}>{block.text}</p>
  if (block.kind === 'chart') return <Chart block={block} />
  if (block.kind === 'treemap') return <Treemap block={block} pick={pick} />
  if (block.kind === 'heatmap') {
    const max = Math.max(0, ...block.values.flat())
    return (
      <Panel title={block.title}>
        <div style={{ display: 'grid', gridTemplateColumns: '32px repeat(24, minmax(6px, 1fr))', gap: 2, fontSize: 10, ...MUTED }}>
          <span />
          {Array.from({ length: 24 }, (_, hour) => (
            <span key={hour}>{hour % 3 === 0 ? hour : ''}</span>
          ))}
          {block.values.map((row, day) => [
            <span key={`d${day}`}>{block.rowLabels[day]}</span>,
            ...row.map((value, hour) => (
              <span
                key={`${day}-${hour}`}
                title={`${block.rowLabels[day]} ${hour}:00 — ${Math.round(value)} ${block.noun}`}
                style={{ height: 14, borderRadius: 2, ...shade(value, max) }}
              />
            )),
          ])}
        </div>
      </Panel>
    )
  }
  if (block.kind === 'calendar') {
    const max = Math.max(0, ...block.weeks.flat())
    return (
      <Panel title={block.title}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `32px repeat(${block.weeks.length}, 13px)`,
            gridTemplateRows: 'repeat(8, 13px)',
            gap: 3,
            fontSize: 10,
            overflowX: 'auto',
            ...MUTED,
          }}
        >
          {block.months.map((month) => (
            <span key={`${month.label}-${month.column}`} style={{ gridColumn: month.column + 2, gridRow: 1, whiteSpace: 'nowrap' }}>
              {month.label}
            </span>
          ))}
          {['Mon', 'Wed', 'Fri'].map((name, index) => (
            <span key={name} style={{ gridColumn: 1, gridRow: index * 2 + 2 }}>
              {name}
            </span>
          ))}
          {block.weeks.map((week, column) =>
            week.map((value, day) =>
              value < 0 ? null : (
                <button
                  key={`${column}-${day}`}
                  type="button"
                  aria-label={block.days[column][day]}
                  title={`${block.days[column][day]} · ${formatUnit(block.unit, value)}`}
                  onClick={() => pickDay(block.days[column][day])}
                  style={{ gridColumn: column + 2, gridRow: day + 2, border: 'none', padding: 0, cursor: 'pointer', borderRadius: 2, ...shade(value, max) }}
                />
              ),
            ),
          )}
        </div>
      </Panel>
    )
  }
  if (block.kind === 'split') {
    const total = block.parts.reduce((sum, part) => sum + part.value, 0)
    return (
      <Panel title={block.title}>
        {!total ? (
          <Empty text={block.empty} />
        ) : (
          <>
            <div style={{ display: 'flex', height: 24, borderRadius: 4, overflow: 'hidden', marginBottom: 8 }}>
              {block.parts.map((part, at) => (
                <span
                  key={`${part.label}:${at}`}
                  title={`${part.label} ${part.value}`}
                  style={{ width: `${(part.value / total) * 100}%`, background: part.tone ? TONES[part.tone] : 'var(--accent)' }}
                />
              ))}
            </div>
            <Legend items={block.parts.map((part) => ({ label: `${part.label} ${part.value}`, color: part.tone ? TONES[part.tone] : 'var(--accent)' }))} />
          </>
        )}
      </Panel>
    )
  }
  if (block.kind === 'ranked') {
    return (
      <Panel title={block.title}>
        {!block.rows.length ? (
          <Empty text={block.empty} />
        ) : (
          <ol style={{ margin: 0, padding: 0, listStyle: 'none', maxHeight: 360, overflow: 'auto' }}>
            {block.rows.map((row, index) => (
              <li
                key={index}
                tabIndex={row.ref ? 0 : undefined}
                onClick={row.ref ? () => open(row.ref!) : undefined}
                onKeyDown={
                  row.ref
                    ? (event) => {
                        if (event.key === 'Enter') open(row.ref!)
                      }
                    : undefined
                }
                style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '5px 0', cursor: row.ref ? 'pointer' : 'default', fontSize: 12 }}
              >
                <span style={{ width: 18, textAlign: 'right', ...MUTED }}>{index + 1}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 6, background: 'var(--surface-3)', marginRight: 6 }}>{row.pill}</span>
                    {row.label}
                  </span>
                  <span style={{ display: 'block', fontSize: 11, ...MUTED }}>{row.sub}</span>
                </span>
                {row.middle ? <span style={{ fontVariantNumeric: 'tabular-nums', ...MUTED }}>{row.middle}</span> : null}
                <strong style={{ fontVariantNumeric: 'tabular-nums', minWidth: 56, textAlign: 'right' }}>{row.value}</strong>
              </li>
            ))}
          </ol>
        )}
      </Panel>
    )
  }
  if (!block.rows.length)
    return (
      <Panel title={block.title}>
        <Empty text={block.empty} />
      </Panel>
    )
  if (block.kind === 'bars') {
    const max = Math.max(0, ...block.rows.map((row) => row.value))
    const detailed = block.rows.some((row) => row.detail)
    return (
      <Panel title={block.title}>
        {block.rows[0]?.parts ? <Legend items={block.rows[0].parts.map((part) => ({ label: part.label, color: seriesColor(part.color) }))} /> : null}
        {block.rows.map((row, at) => (
          <div
            key={`${row.label}:${at}`}
            style={{
              display: 'grid',
              gridTemplateColumns: `minmax(24px, max-content) minmax(60px, 1fr) 64px${detailed ? ' minmax(0, 1.2fr)' : ''}`,
              gap: 10,
              alignItems: 'center',
              fontSize: 12,
              padding: '3px 0',
            }}
          >
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                width: detailed ? 160 : 96,
                color: row.tone ? TONES[row.tone] : undefined,
              }}
              title={row.label}
            >
              {row.label}
            </span>
            <span style={{ height: 10, borderRadius: 3, background: 'var(--surface-3)' }}>
              <span
                style={{
                  display: 'flex',
                  overflow: 'hidden',
                  height: 10,
                  borderRadius: 3,
                  width: `${max > 0 ? Math.max((row.value / max) * 100, row.value > 0 ? 1 : 0) : 0}%`,
                }}
              >
                {(row.parts ?? [{ label: row.label, value: row.value || 1, color: row.color }]).map((part) => (
                  <span
                    key={part.label}
                    title={row.parts ? `${part.label} ${Math.round((part.value / row.value) * 100)}%` : undefined}
                    style={{
                      flex: `${part.value} 1 0`,
                      background: part.color !== undefined ? seriesColor(part.color) : row.tone ? TONES[row.tone] : 'var(--accent)',
                    }}
                  />
                ))}
              </span>
            </span>
            <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{row.text}</span>
            {detailed ? <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...MUTED }}>{row.detail}</span> : null}
          </div>
        ))}
        {block.footer ? (
          <div
            style={{
              marginTop: 10,
              padding: '6px 10px',
              borderRadius: 6,
              fontSize: 12,
              background: 'var(--surface-3)',
              color: block.footer.tone ? TONES[block.footer.tone] : undefined,
            }}
          >
            {block.footer.text}
          </div>
        ) : null}
      </Panel>
    )
  }
  return (
    <Panel title={block.title}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead style={MUTED}>
            <tr>
              {block.columns.map((column, at) => (
                <th key={`${column.label}:${at}`} style={{ ...CELL, textAlign: column.align ?? 'left', fontWeight: 500 }}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, index) => (
              <tr
                key={index}
                tabIndex={row.ref ? 0 : undefined}
                onClick={row.ref ? () => open(row.ref!) : undefined}
                onKeyDown={
                  row.ref
                    ? (event) => {
                        if (event.key === 'Enter') open(row.ref!)
                      }
                    : undefined
                }
                style={{ borderTop: '1px solid var(--border)', cursor: row.ref ? 'pointer' : 'default', color: row.tone ? TONES[row.tone] : 'var(--text)' }}
              >
                {row.cells.map((value, at) => (
                  <td
                    key={at}
                    style={{
                      ...CELL,
                      textAlign: block.columns[at]?.align ?? 'left',
                      ...(block.columns[at]?.grow
                        ? { wordBreak: 'break-word' as const }
                        : { whiteSpace: 'nowrap' as const, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }),
                    }}
                  >
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

const shade = (value: number, max: number): React.CSSProperties =>
  value > 0 && max > 0 ? { background: '#2fa36b', opacity: 0.25 + 0.75 * (value / max) } : { background: 'var(--surface-3)' }

const SAFE_COLORS_KEY = 'brumby:colorBlindSafe'

export function ArchiveReportView({ report, services, placement, close, header }: WebPluginViewProps & { report: ArchiveReportId; header?: React.ReactNode }) {
  const service = services.archive
  const cwd = services.repository?.cwd ?? services.session?.session?.cwd ?? null
  const [view, setView] = useState('')
  const [range, setRange] = useState<ArchiveRange>('30d')
  const [scoped, setScoped] = useState(false)
  const [choices, setChoices] = useState<Record<string, string>>({})
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null)
  const [asking, setAsking] = useState<'confirm' | 'running' | null>(null)
  const [focus, setFocus] = useState('')
  const [safeColors, setSafeColors] = useState(() => typeof window !== 'undefined' && window.localStorage.getItem(SAFE_COLORS_KEY) === '1')
  setColorBlindSafe(safeColors)
  const session = services.session?.session ?? null
  const sessionRef = report === 'session' && session?.provider ? { provider: session.provider, sessionId: session.sessionId } : null
  const [document_, setDocument] = useState<ArchiveDocument | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const serviceRef = useRef(service)
  serviceRef.current = service
  const docked = placement !== 'overlay'
  const request: ArchiveRequest = {
    report,
    view: view || undefined,
    range,
    cwd: scoped ? cwd : null,
    session: sessionRef,
    from: custom?.from,
    to: custom?.to,
    provider: (choices.provider || null) as ArchiveRequest['provider'],
    model: choices.model || null,
    options: choices,
  }

  useEffect(() => {
    if (!serviceRef.current) return undefined
    const controller = new AbortController()
    serviceRef.current
      .read(request, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) {
          setDocument(next)
          setError(null)
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not read the report')
      })
    return () => controller.abort()
  }, [report, view, range, scoped, cwd, choices, custom, sessionRef?.sessionId, tick])

  useEffect(() => {
    if (!document_?.scan.running) return undefined
    const timer = setTimeout(() => setTick((value) => value + 1), SCAN_POLL_MS)
    return () => clearTimeout(timer)
  }, [document_])

  useEffect(() => {
    if (docked) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [docked, close])

  const open = (ref: ArchiveRef) => {
    const navigation = services['session-navigation']
    if (!navigation) return
    if (!docked) close()
    navigation.open({ provider: ref.provider, sessionId: ref.sessionId, providerInstanceId: ref.providerInstanceId }, ref.messageUuid)
  }

  const inPanels = new Set(document_?.blocks.flatMap((block) => block.controls ?? []) ?? [])
  const control_ = (control: ArchiveControl) => {
    const set = (value: string) => setChoices((previous) => ({ ...previous, [control.id]: value }))
    return control.options.length <= 3 ? (
      <Segments key={control.id} label={control.label} options={control.options} value={control.value} onSelect={set} />
    ) : (
      <select
        key={control.id}
        aria-label={control.label}
        value={control.value}
        onChange={(event) => set(event.target.value)}
        style={{ fontSize: 12, maxWidth: 220 }}
      >
        {control.options.map((option) => (
          <option key={option.id} value={option.id}>
            {control.label}: {option.label}
          </option>
        ))}
      </select>
    )
  }
  const generate = () => {
    if (asking !== 'confirm') {
      setAsking('confirm')
      return
    }
    setAsking('running')
    void serviceRef.current
      ?.insight({ ...request, options: { ...choices, focus } })
      .then(({ id }) => {
        setChoices((previous) => ({ ...previous, insight: id }))
        setTick((value) => value + 1)
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not generate'))
      .finally(() => setAsking(null))
  }

  const body = (
    <div
      data-plugin-view={report}
      style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: 'var(--surface)', color: 'var(--text)' }}
    >
      {header}
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
        {(document_?.views.length ?? 0) > 1 ? (
          <Segments label="Report view" options={document_!.views} value={document_!.view} onSelect={setView} />
        ) : (
          <strong style={{ fontSize: 13 }}>{document_?.title}</strong>
        )}
        {(document_?.controls ?? []).filter((control) => !inPanels.has(control.id)).map(control_)}
        <span style={{ flex: 1 }} />
        {report === 'session' ? null : (
          <>
            <select
              aria-label="Time range"
              value={custom ? 'custom' : range}
              onChange={(event) => {
                setCustom(null)
                setRange(event.target.value as ArchiveRange)
              }}
              style={{ fontSize: 12 }}
            >
              {custom ? <option value="custom">Custom</option> : null}
              {ARCHIVE_RANGES.map((entry) => (
                <option key={entry} value={entry}>
                  {RANGE_LABELS[entry]}
                </option>
              ))}
            </select>
            <input
              type="date"
              aria-label="From"
              value={custom?.from ?? document_?.window?.from ?? ''}
              onChange={(event) =>
                setCustom(event.target.value ? { from: event.target.value, to: custom?.to ?? new Date().toLocaleDateString('sv-SE') } : null)
              }
              style={{ fontSize: 12 }}
            />
            <input
              type="date"
              aria-label="To"
              value={custom?.to ?? ''}
              onChange={(event) => setCustom(event.target.value ? { from: custom?.from ?? event.target.value, to: event.target.value } : null)}
              style={{ fontSize: 12 }}
            />
          </>
        )}
        {report === 'edits' ? (
          <input
            aria-label="Filter by file path"
            placeholder="Filter by file path"
            value={choices.path ?? ''}
            onChange={(event) => setChoices((previous) => ({ ...previous, path: event.target.value, page: '1' }))}
            style={{ fontSize: 12, width: 220 }}
          />
        ) : null}
        {report === 'quality' && document_?.view === 'insights' ? (
          <input
            aria-label="Focus"
            placeholder="Optional focus"
            value={focus}
            onChange={(event) => setFocus(event.target.value)}
            style={{ fontSize: 12, width: 200 }}
          />
        ) : null}
        {report === 'session' || (report === 'quality' && (document_?.view === 'insights' || document_?.view === 'friction')) ? (
          <button type="button" disabled={asking === 'running'} onClick={generate} style={BUTTON}>
            {asking === 'confirm'
              ? 'Confirm: spends usage'
              : asking === 'running'
                ? 'Asking the model…'
                : report === 'session'
                  ? 'Analyze tool effectiveness'
                  : document_?.view === 'friction'
                    ? 'Summarise day'
                    : 'Generate insight'}
          </button>
        ) : null}
        {cwd && report !== 'session' ? (
          <button type="button" aria-pressed={scoped} onClick={() => setScoped((value) => !value)} style={BUTTON}>
            {scoped ? 'This project' : 'All projects'}
          </button>
        ) : null}
        <button
          type="button"
          aria-pressed={safeColors}
          title="Colour-blind safe chart colours"
          onClick={() => {
            window.localStorage.setItem(SAFE_COLORS_KEY, safeColors ? '0' : '1')
            setSafeColors(!safeColors)
          }}
          style={BUTTON}
        >
          {safeColors ? 'Safe colours' : 'Colours'}
        </button>
        <button
          type="button"
          title="Read sessions that changed since the last scan"
          disabled={document_?.scan.running}
          onClick={() => {
            void serviceRef.current?.rescan().then(() => setTick((value) => value + 1))
          }}
          style={BUTTON}
        >
          {document_?.scan.running ? 'Refreshing…' : 'Refresh'}
        </button>
        <button
          type="button"
          title="Read every session again"
          disabled={document_?.scan.running}
          onClick={() => {
            void serviceRef.current?.rescan(true).then(() => setTick((value) => value + 1))
          }}
          style={BUTTON}
        >
          Re-read all
        </button>
        {document_ ? (
          <button type="button" onClick={() => void navigator.clipboard.writeText(reportMarkdown(document_, 200))} style={BUTTON}>
            Copy
          </button>
        ) : null}
        {document_ ? (
          <button
            type="button"
            onClick={() => {
              const url = URL.createObjectURL(new Blob([reportCsv(document_)], { type: 'text/csv' }))
              const link = window.document.createElement('a')
              link.href = url
              link.download = `${document_.report}-${document_.view}.csv`
              link.click()
              URL.revokeObjectURL(url)
            }}
            style={BUTTON}
          >
            CSV
          </button>
        ) : null}
        {document_ && services.composer?.insertText ? (
          <button
            type="button"
            onClick={() => {
              services.composer!.insertText!(`${reportMarkdown(document_, 25)}\nWhat should I change based on this report?`)
              if (!docked) close()
            }}
            style={BUTTON}
          >
            Ask agent
          </button>
        ) : null}
        {!docked ? (
          <button type="button" aria-label="Close" onClick={close} style={{ fontSize: 12 }}>
            ✕
          </button>
        ) : null}
      </div>
      <div style={{ padding: '6px 16px', fontSize: 12, color: 'var(--text-2)' }}>
        {document_ ? `${document_.subtitle} · ${scanLabel(document_)}` : 'Reading sessions…'}
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '8px 16px 16px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        {error ? (
          <div role="alert" style={{ color: TONES.bad, fontSize: 13 }}>
            {error}
          </div>
        ) : null}
        {document_ ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'stretch' }}>
            {document_.blocks.map((block, index) => (
              <div
                key={`${document_.view}-${index}`}
                style={{ flex: block.half ? '1 1 420px' : '1 1 100%', minWidth: 0, display: 'flex', flexDirection: 'column' }}
              >
                <PanelControls.Provider
                  value={(block.controls ?? [])
                    .map((id) => document_.controls.find((control) => control.id === id))
                    .filter((control) => control !== undefined)
                    .map(control_)}
                >
                  {block.kind === 'tiles' && block.controls?.length ? (
                    <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                      {block.controls.map((id) => {
                        const control = document_.controls.find((entry) => entry.id === id)
                        return control ? control_(control) : null
                      })}
                    </div>
                  ) : null}
                  <Block
                    block={block}
                    open={open}
                    pickDay={(day) => setCustom(custom?.from === day && custom.to === day ? null : { from: day, to: day })}
                    pick={(control, value) => setChoices((previous) => ({ ...previous, [control]: previous[control] === value ? '' : value }))}
                  />
                </PanelControls.Provider>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
  if (docked) return body
  return (
    <div
      role="dialog"
      aria-label={document_?.title ?? 'Report'}
      onClick={close}
      style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.4)' }}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        style={{
          width: 'min(1200px, calc(100vw - 32px))',
          height: 'min(860px, calc(100vh - 48px))',
          border: '1px solid var(--border-2)',
          borderRadius: 12,
          overflow: 'hidden',
          boxShadow: '0 16px 48px var(--shadow, rgba(0,0,0,0.3))',
        }}
      >
        {body}
      </div>
    </div>
  )
}
