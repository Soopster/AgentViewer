'use client'
// The dependency graph: one column per wave, curved edges, the critical path in
// amber, and the selected issue's whole lineage lit.
import { useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { graphLayout, lineage, STATE_GLYPH, type Bead, type BeadIndex } from '@/lib/beads/model'
import { STATE_COLOR } from './colors'

const NODE_W = 220,
  NODE_H = 54,
  GAP_X = 70,
  GAP_Y = 16,
  PAD = 16

export function GraphView({
  issues,
  index,
  root,
  shown,
  selected,
  select,
  link,
  unlink,
}: {
  issues: readonly Bead[]
  index: BeadIndex
  root?: string
  shown: ReadonlySet<string>
  selected: string | null
  select: (id: string) => void
  link: (dependent: string, on: string) => void
  unlink: (dependent: string, on: string) => void
}) {
  const [zoom, setZoom] = useState(1)
  const [closed, setClosed] = useState(false)
  const [from, setFrom] = useState<string | null>(null)
  const [edgeAt, setEdge] = useState<{ from: string; to: string } | null>(null)
  // Press one issue and release on another: the second now waits on the first.
  const startLink = (id: string) => (event: ReactPointerEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    setFrom(id)
    window.addEventListener(
      'pointerup',
      (up) => {
        setFrom(null)
        const target = document.elementFromPoint(up.clientX, up.clientY)?.closest('[data-bead]')?.getAttribute('data-bead')
        if (target && target !== id) link(target, id)
      },
      { once: true },
    )
  }
  const layout = useMemo(() => graphLayout(issues, index, { root, includeClosed: closed }), [issues, index, root, closed])
  const at = new Map<string, { x: number; y: number }>()
  layout.layers.forEach((layer, column) => layer.forEach((id, row) => at.set(id, { x: PAD + column * (NODE_W + GAP_X), y: PAD + 20 + row * (NODE_H + GAP_Y) })))
  const width = PAD * 2 + Math.max(1, layout.layers.length) * (NODE_W + GAP_X) - GAP_X
  const height = PAD * 2 + 20 + Math.max(1, ...layout.layers.map((layer) => layer.length)) * (NODE_H + GAP_Y)
  const lit = selected && at.has(selected) ? lineage(selected, layout.edges) : null
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        {from ? <span className="font-medium text-foreground">Release on the issue that should wait for {from}</span> : null}
        {edgeAt && index.byId.get(edgeAt.to)?.deps.some((dep) => dep.on === edgeAt.from) ? (
          <button
            type="button"
            className="rounded border px-2 text-foreground"
            onClick={() => {
              unlink(edgeAt.to, edgeAt.from)
              setEdge(null)
            }}
          >
            Remove: {edgeAt.to} waits on {edgeAt.from}
          </button>
        ) : null}
        <span>
          Drag one issue onto another to add a dependency · {layout.layers.length} waves · everything in a column can run in parallel
          {layout.critical.length ? ` · critical path ${layout.critical.join(' → ')}` : ''}
        </span>
        <label className="ml-auto flex items-center gap-1">
          <input type="checkbox" checked={closed} onChange={(event) => setClosed(event.target.checked)} />
          Show done
        </label>
        <label className="flex items-center gap-1">
          Zoom
          <input type="range" aria-label="Graph zoom" min={0.4} max={1.4} step={0.1} value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-muted/20">
        {layout.layers.length ? (
          <svg width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Dependency graph">
            <defs>
              <marker id="beads-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0 0L8 4L0 8z" fill="context-stroke" />
              </marker>
            </defs>
            {layout.layers.map((_, column) => (
              <text key={column} x={PAD + column * (NODE_W + GAP_X)} y={PAD + 6} fontSize="10" fill="var(--muted-foreground)">
                WAVE {column + 1}
              </text>
            ))}
            {layout.edges.map((edge) => {
              const from = at.get(edge.from)!,
                to = at.get(edge.to)!
              const x1 = from.x + NODE_W,
                y1 = from.y + NODE_H / 2,
                x2 = to.x,
                y2 = to.y + NODE_H / 2,
                bend = Math.max(30, (x2 - x1) / 2)
              const faded = lit && !(lit.has(edge.from) && lit.has(edge.to))
              return (
                <path
                  key={`${edge.from}>${edge.to}`}
                  d={`M${x1} ${y1}C${x1 + bend} ${y1},${x2 - bend} ${y2},${x2} ${y2}`}
                  fill="none"
                  stroke={edge.critical ? '#f59e0b' : 'var(--muted-foreground)'}
                  strokeWidth={edge.critical ? 2.5 : 1.4}
                  opacity={faded ? 0.15 : 0.85}
                  strokeDasharray={edge.type === 'conditional-blocks' ? '6 4' : edge.type === 'waits-for' ? '2 3' : undefined}
                  markerEnd="url(#beads-arrow)"
                  className="cursor-pointer"
                  onClick={() => setEdge({ from: edge.from, to: edge.to })}
                >
                  <title>{`${edge.to} waits on ${edge.from}${edge.type === 'blocks' ? '' : ` (${edge.type})`} (click to remove)`}</title>
                </path>
              )
            })}
            {[...at].map(([id, position]) => {
              const bead = index.byId.get(id)!,
                state = index.state.get(id)!,
                color = STATE_COLOR[state]
              const faded = (lit && !lit.has(id)) || !shown.has(id)
              return (
                <g
                  key={id}
                  data-bead={id}
                  onPointerDown={startLink(id)}
                  transform={`translate(${position.x} ${position.y})`}
                  opacity={faded ? 0.3 : 1}
                  role="button"
                  tabIndex={0}
                  aria-label={`${id} ${bead.title}`}
                  aria-pressed={selected === id}
                  className="cursor-pointer outline-none"
                  onClick={() => select(id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      select(id)
                    }
                  }}
                >
                  <rect
                    width={NODE_W}
                    height={NODE_H}
                    rx="8"
                    fill="var(--card)"
                    stroke={selected === id ? color : 'var(--border)'}
                    strokeWidth={selected === id ? 2.5 : 1}
                  />
                  <rect width="4" height={NODE_H} rx="2" fill={color} />
                  <text x="14" y="20" fontSize="11" fill={color}>
                    {STATE_GLYPH[state]} {id} · P{bead.priority}
                    {bead.assignee ? ` · @${bead.assignee.slice(0, 12)}` : ''}
                  </text>
                  <text x="14" y="40" fontSize="12.5" fill="var(--card-foreground)">
                    {bead.title.length > 30 ? `${bead.title.slice(0, 29)}…` : bead.title}
                  </text>
                  <title>{bead.title}</title>
                </g>
              )
            })}
          </svg>
        ) : (
          <p className="p-6 text-sm text-muted-foreground">No blocking dependencies yet. Add a blocker to an issue, or pour a formula.</p>
        )}
      </div>
      {layout.loose.length ? (
        <div className="flex max-h-24 flex-wrap gap-1 overflow-auto text-xs">
          <span className="text-muted-foreground">No dependencies:</span>
          {layout.loose
            .filter((id) => shown.has(id))
            .map((id) => (
              <button
                key={id}
                data-bead={id}
                onPointerDown={startLink(id)}
                type="button"
                className="touch-none select-none rounded border px-2 py-0.5"
                aria-pressed={selected === id}
                onClick={() => select(id)}
              >
                {id} {index.byId.get(id)!.title.slice(0, 40)}
              </button>
            ))}
        </div>
      ) : null}
    </div>
  )
}
