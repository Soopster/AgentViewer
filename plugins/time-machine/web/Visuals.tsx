'use client'
import { useEffect, useRef, useState, useMemo, type PointerEvent } from 'react'
import type { Moment, Change } from '../../../lib/plugins/timeMachine'
import type { HistoryModel } from '../useHistory'
import { markers, stamp, kind, failed } from '../model'
import css from './time.module.css'

const colors = ['#42b9cf', '#a18af4', '#ef9c64', '#4bb895', '#de86b7', '#7fa7e6']
export function tone(name: string) {
  const base = ['Git', 'codex', 'claude', 'Now'].indexOf(name)
  return colors[base < 0 ? 4 + (name.length % 2) : base]
}
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(640)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const observer = new ResizeObserver(([entry]) => resize(Math.max(80, Math.floor(entry.contentRect.width))))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

export function Track({ h }: { h: HistoryModel }) {
  const { ref, width } = useWidth()
  const [hover, setHover] = useState<number>()
  const [cluster, setCluster] = useState<Moment[]>([])
  const [brush, setBrush] = useState<{ start: number; end: number; pin?: 'A' | 'B' }>()
  const compact = width < 580
  const gutter = compact ? 0 : 106
  const size = width - gutter
  const bins = Math.max(8, Math.floor(size / 10))
  const { cells, start, end } = useMemo(() => markers(h.list, bins, h.zoom, h.selected!, h.runs), [bins, h.list, h.zoom, h.selected, h.runs])
  const step = size / bins
  const x = (i: number) => gutter + (i + 0.5) * step
  const col = (e: PointerEvent) => Math.min(bins - 1, Math.max(0, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - gutter) / step)))
  const pos = (m?: Moment) => (m ? cells.findIndex((c) => c.items.some((item) => item.id === m.id && item.sha === m.sha)) : -1)
  const point = pos(h.selected)
  const a = pos(h.start ?? h.a),
    b = pos(h.finish ?? h.b)
  const left = brush && brush.pin !== 'B' ? brush.start : a,
    right = brush && brush.pin !== 'A' ? brush.end : b
  const visible = cells.flatMap((c) => c.items)
  const names = Array.from(new Set(visible.map(kind)))
    .filter((n) => n !== 'Now')
    .sort((a, b) => (a === 'Git' ? -1 : b === 'Git' ? 1 : a.localeCompare(b)))
  const lanes = compact ? [] : names.slice(0, 5)
  const peak = Math.max(1, ...cells.map((c) => c.items.length))
  const base = compact ? 60 : 81,
    height = base + lanes.length * 19 + 15
  const nearest = (i: number) => {
    const at = start + ((end - start) * i) / (bins - 1)
    return visible.reduce((best, m) => (Math.abs(m.at - at) < Math.abs(best.at - at) ? m : best))
  }
  const tickCount = Math.max(1, Math.min(Math.floor(size / 139), Math.floor((end - start) / (end - start > 86400000 ? 86400000 : 60000))))
  function finish(e: PointerEvent<SVGSVGElement>) {
    if (!brush) return
    const i = col(e)
    setBrush(undefined)
    if (brush.pin) {
      h.pin(brush.pin, nearest(i))
      return
    }
    if (i !== brush.start) {
      const first = Math.min(i, brush.start),
        last = Math.max(i, brush.start)
      h.pin('A', cells[first].items.at(-1) ?? nearest(first))
      h.pin('B', cells[last].items[0] ?? nearest(last))
      return
    }
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top
    const lane = lanes[Math.floor((y - base - 3) / 19)]
    const group = cells[i].items.filter((m) => !lane || kind(m) === lane)
    if (group.length > 1) setCluster(group)
    else h.select(group[0] ?? nearest(i))
  }
  const focus = hover === undefined ? null : cells[hover]
  const tooltipAt = (i: number) => Math.max(0, Math.min(width - 280, x(i) - 120))
  return (
    <div
      className={css.track}
      ref={ref}
      onMouseLeave={() => setHover(undefined)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && cluster.length) {
          setCluster([])
          e.stopPropagation()
        }
      }}
    >
      <svg
        width="100%"
        height={height}
        aria-label="Repository activity"
        role="group"
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          h.pause()
          setCluster([])
          const i = col(e)
          const pin = (e.target as Element).closest('[data-pin]')?.getAttribute('data-pin') as 'A' | 'B' | undefined
          setBrush({ start: i, end: i, pin })
        }}
        onPointerMove={(e) => {
          const i = col(e)
          setHover(i)
          if (brush) setBrush({ ...brush, end: i, start: brush.pin ? i : brush.start })
        }}
        onPointerCancel={() => setBrush(undefined)}
        onPointerUp={finish}
      >
        {!compact && (
          <>
            <text x="0" y="17">
              Activity
            </text>
            <text x="0" y="44" style={{ fontSize: 19, fill: 'var(--text)', fontWeight: 600 }}>
              {visible.length}
            </text>
            <text x="0" y="62">
              moments
            </text>
          </>
        )}
        {Array.from({ length: tickCount + 1 }, (_, i) => {
          const at = start + ((end - start) * i) / tickCount
          const xx = gutter + (size * i) / tickCount
          return (
            <g key={i}>
              <path d={'M' + xx + ' 22V' + height} stroke="var(--border)" strokeDasharray="3 4" />
              <text x={xx} y="15" textAnchor={i === 0 ? 'start' : i === tickCount ? 'end' : 'middle'}>
                {new Date(at).toLocaleString(
                  undefined,
                  end - start > 86400000
                    ? { month: 'short', day: 'numeric' }
                    : { hour: '2-digit', minute: '2-digit', second: end - start < 60000 ? '2-digit' : undefined },
                )}
              </text>
            </g>
          )
        })}
        {lanes.map((name, i) => (
          <g key={name} transform={'translate(0 ' + (base + 13 + i * 19) + ')'}>
            <circle cx={4} r={3} fill={tone(name)} />
            <text x={14} y={4}>
              {name.slice(0, 10)} · {visible.filter((m) => kind(m) === name).length}
            </text>
            <path d={'M' + gutter + ' 0H' + width} stroke="var(--border)" />
          </g>
        ))}
        {left >= 0 && right >= 0 && (
          <rect
            x={x(Math.min(left, right)) - step / 2}
            y={20}
            width={(Math.abs(right - left) + 1) * step}
            height={height - 20}
            fill="var(--ink)"
            opacity=".13"
          />
        )}
        {cells.map((c, i) => {
          if (!c.items.length && !c.runs.length) return null
          const counts = new Map<string, number>()
          for (const m of c.items) counts.set(kind(m), (counts.get(kind(m)) ?? 0) + 1)
          let y = base - 3
          return (
            <g key={i} opacity={hover == null || hover === i ? 1 : 0.68}>
              {Array.from(counts, ([name, n]) => {
                const bar = ((base - 27) * n) / peak
                y -= bar
                const lane = lanes.indexOf(name)
                return (
                  <g key={name} fill={tone(name)}>
                    <rect x={x(i) - step * 0.38} y={y} width={step * 0.76} height={Math.max(1, bar - 0.5)} rx={1.5} />
                    {lane >= 0 && <circle cx={x(i)} cy={base + 13 + lane * 19} r={Math.min(6, 2 + Math.sqrt(n))} />}
                  </g>
                )
              })}
              {c.runs.length > 0 && <circle cx={x(i)} cy={base} r={3} fill={c.runs.some(failed) ? 'var(--red)' : 'var(--green)'} />}
            </g>
          )
        })}
        {[point, hover].map((i, j) =>
          i != null && i >= 0 ? (
            <line
              key={j}
              x1={x(i)}
              x2={x(i)}
              y1={22}
              y2={height}
              stroke={j ? 'var(--text-2)' : 'var(--ink)'}
              strokeWidth={j ? 1 : 2}
              strokeDasharray={j ? '3 3' : undefined}
            />
          ) : null,
        )}
        {point >= 0 && <circle cx={x(point)} cy={base - 3} r={4} stroke="var(--surface)" strokeWidth="2" fill="var(--ink)" />}
        {[left, right].map((i, j) =>
          i < 0 ? null : (
            <g key={j} data-pin={j ? 'B' : 'A'} style={{ cursor: 'ew-resize' }}>
              <line x1={x(i)} x2={x(i)} y1={22} y2={height} stroke={colors[j]} strokeWidth={3} />
              <rect x={Math.min(width - 18, x(i) - 9)} y={j ? height - 18 : 21} width={18} height={18} fill={colors[j]} rx={4} />
              <text x={Math.min(width - 9, x(i))} y={j ? height - 5 : 34} textAnchor="middle" style={{ fill: '#131927', fontWeight: 700 }}>
                {j ? 'B' : 'A'}
              </text>
            </g>
          ),
        )}
      </svg>
      {focus && hover !== undefined && !cluster.length && (
        <div className={css.tip} style={{ left: tooltipAt(hover) }}>
          <strong>
            {focus.items.length} moments · {focus.runs.length} checks
          </strong>
          {focus.items.slice(0, 3).map((m) => (
            <div key={m.id}>
              {stamp(m.at)} · {kind(m)}
              <br />
              {m.label}
            </div>
          ))}
          <small>{brush ? 'Release to set range' : focus.items.length > 1 ? 'Click to choose a moment' : 'Drag to compare'}</small>
        </div>
      )}
      {cluster.length > 0 && (
        <div className={css.cluster}>
          <button onClick={() => setCluster([])}>Close group ×</button>
          {cluster.map((m) => (
            <button
              key={m.id}
              onClick={() => {
                h.select(m)
                setCluster([])
              }}
            >
              {stamp(m.at)} · {kind(m)} · {m.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

type Tile = { file: Change; x: number; y: number; width: number; height: number }
const weight = (f: Change) => Math.max(1, f.added + f.removed)
// Split contiguous groups at half the changed lines along the longer axis.
function partition(files: Change[], x: number, y: number, width: number, height: number): Tile[] {
  if (!files.length) return []
  if (files.length === 1) return [{ file: files[0], x, y, width, height }]
  const total = files.reduce((s, f) => s + weight(f), 0)
  let i = 1,
    part = weight(files[0])
  while (i < files.length - 1 && part + weight(files[i]) / 2 < total / 2) part += weight(files[i++])
  const dx = width >= height ? (width * part) / total : width
  const dy = width >= height ? height : (height * part) / total
  return [
    ...partition(files.slice(0, i), x, y, dx, dy),
    ...partition(
      files.slice(i),
      width >= height ? x + dx : x,
      width >= height ? y : y + dy,
      width >= height ? width - dx : width,
      width >= height ? height : height - dy,
    ),
  ]
}
export function ChangeMap({ h }: { h: HistoryModel }) {
  const { ref, width } = useWidth()
  const [hover, setHover] = useState<Change>()
  const sorted = useMemo(() => [...h.changes].sort((a, b) => weight(b) - weight(a)), [h.changes])
  const height = Math.min(260, Math.max(112, Math.round(width * 0.31)))
  const tiles = useMemo(() => partition(sorted.slice(0, 50), 0, 0, width, height), [sorted, width, height])
  const focus = hover ?? h.active
  return (
    <div className={css.overview}>
      <div className={css.summary}>
        <div>
          <small>{h.notes[0]}</small>
          <h3>{h.notes[1]}</h3>
          <small>{h.basis || h.notes[2]}</small>
        </div>
        <div className={css.map} ref={ref}>
          <div className={css.caption}>
            <strong>Change map</strong>
            <small>{sorted.length > 50 ? 'Top 50 files · ' : ''}Area by lines changed</small>
          </div>
          <div style={{ height, position: 'relative' }} onMouseLeave={() => setHover(undefined)}>
            {tiles.map(({ file: f, x, y, width: w, height: ht }) => {
              const color = f.binary ? '#b193ed' : f.removed > f.added ? '#ed887b' : f.status === 'A' ? '#39b997' : '#5499e6'
              return (
                <button
                  key={f.path}
                  aria-pressed={h.active === f}
                  title={f.path}
                  aria-label={'Preview ' + f.path}
                  onMouseEnter={() => setHover(f)}
                  onClick={() => h.setFile(f.path)}
                  style={{
                    left: x,
                    top: y,
                    width: Math.max(0, w - 2),
                    height: Math.max(0, ht - 2),
                    background: 'color-mix(in srgb,' + color + ' ' + (h.active === f ? 52 : 30) + '%,var(--surface))',
                    borderColor: color,
                  }}
                >
                  {w > 47 && ht > 22 && <span>{f.path.split('/').at(-1)}</span>}
                  {w > 68 && ht > 44 && (
                    <small>
                      +{f.added} −{f.removed}
                    </small>
                  )}
                </button>
              )
            })}
          </div>
          <div className={css.caption}>
            <span title={focus?.path}>{focus?.path}</span>
            <small>{focus?.binary ? 'Binary' : '+' + focus?.added + ' −' + focus?.removed}</small>
          </div>
        </div>
        <div className={css.ranking}>
          {sorted.map((f) => (
            <button key={f.path} aria-pressed={f === h.active} onClick={() => h.setFile(f.path)}>
              <span>{f.status}</span>
              <span title={f.path}>{f.path}</span>
              <small>{f.binary ? 'Binary' : '+' + f.added + ' −' + f.removed}</small>
              <i style={{ width: (weight(f) / weight(sorted[0])) * 100 + '%' }} />
            </button>
          ))}
        </div>
      </div>
      <div className={css.detail}>
        <div className={css.bar}>
          <strong style={{ fontSize: 13 }}>Preview</strong>
          <small style={{ flex: 1 }} title={h.active?.path}>
            {h.active?.path}
          </small>
          <button onClick={() => h.setTab(1)}>Open changes ↗</button>
        </div>
        <pre className={css.diff} key={h.active?.path + h.selected!.id}>
          {h.preview.split('\n').map((line, i) => (
            <span
              key={i}
              style={{ color: line.startsWith('+') ? 'var(--green)' : line.startsWith('-') ? 'var(--red)' : line.startsWith('@@') ? 'var(--ink)' : undefined }}
            >
              {line || ' '}
            </span>
          ))}
        </pre>
      </div>
    </div>
  )
}
