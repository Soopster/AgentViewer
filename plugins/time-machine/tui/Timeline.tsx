/** @jsxImportSource @opentui/react */
import { SpanText } from '../../../tui/opentui/shell/sdk'
import { useLayoutEffect, useMemo, useState, useRef } from 'react'
import { extend } from '@opentui/react'
import { SliderRenderable, type MouseEvent } from '@opentui/core'
import { fitText, type TuiThemePalette } from '../../../tui/opentui/shell/sdk'
import type { Moment } from '../../../lib/plugins/timeMachine'
import type { HistoryModel } from '../useHistory'
import { markers, stamp, kind, failed, glyph } from '../model'

declare module '@opentui/react' {
  interface OpenTUIComponents {
    historySlider: typeof SliderRenderable
  }
}
extend({ historySlider: SliderRenderable })

type Props = {
  h: HistoryModel
  width: number
  theme: TuiThemePalette
  accent: string
  roomy: boolean
  lanes: string[]
  openCluster: (moments: Moment[]) => void
}

// The native slider publishes both mouse and programmatic changes. Sync the
// thumb before subscribing so playback and filtering never feed back as input.
function Scrubber({ h, size, theme, accent }: { h: HistoryModel; size: number; theme: TuiThemePalette; accent: string }) {
  const ref = useRef<SliderRenderable>(null)
  useLayoutEffect(() => {
    const slider = ref.current
    if (!slider) return
    slider.max = h.list.length - 1
    slider.value = h.list.length - 1 - h.index
    const change = ({ value }: { value: number }) => {
      const m = h.list[h.list.length - 1 - Math.round(value)]
      if (m && m.id !== h.selected?.id) h.select(m)
    }
    slider.on('change', change)
    return () => {
      slider.off('change', change)
    }
  })
  return (
    <historySlider
      ref={ref}
      orientation="horizontal"
      height={1}
      width={size}
      min={0}
      viewPortSize={Math.max(0.05, h.list.length * 0.025)}
      backgroundColor={theme.surface3}
      foregroundColor={accent}
    />
  )
}

export function Timeline({ h, width, theme: t, accent, roomy, lanes, openCluster }: Props) {
  const [hover, setHover] = useState<number>()
  const [hoverLane, setHoverLane] = useState<string>()
  const [drag, setDrag] = useState<'A' | 'B' | 'playhead'>()
  const frozen = useRef<ReturnType<typeof markers> | null>(null)
  const margin = width >= 76 ? 10 : 0
  const size = Math.max(2, width - margin - 1)
  const current = useMemo(
    () => (h.selected ? markers(h.list, size, h.zoom, h.selected, h.runs) : null),
    [h.list, size, h.zoom, h.selected, h.runs],
  )
  if (!current || !h.selected) return <text fg={t.muted}>{h.status}</text>
  const track = drag && frozen.current ? frozen.current : current
  const { start, end, cells } = track
  const xOf = (m?: Moment) =>
    !m || m.at < start || m.at > end ? -1 : Math.round(((m.at - start) / Math.max(1, end - start)) * (size - 1))
  const a = xOf(h.a ?? h.start),
    b = xOf(h.b ?? h.finish),
    head = xOf(h.selected)
  const col = (e: MouseEvent) => Math.max(0, Math.min(size - 1, e.x - (e.currentTarget?.x ?? 0) - margin))
  const target = (x: number) => {
    const bucket = cells[x]?.items
    if (bucket?.length) return bucket[0]
    const at = start + ((end - start) * x) / (size - 1)
    return h.list.reduce((best, m) => (Math.abs(m.at - at) < Math.abs(best.at - at) ? m : best))
  }
  const point = (x: number, handle: 'A' | 'B' | 'playhead') => {
    const m = (handle === 'A' ? cells[x]?.items.at(-1) : cells[x]?.items[0]) ?? target(x)
    if (handle === 'playhead') {
      if (m !== h.selected) h.select(m)
    } else h.pin(handle, m)
  }
  const finish = () => {
    frozen.current = null
    setDrag(undefined)
  }
  const inLane = (x: number, label?: string) =>
    label ? (cells[x]?.items.filter((m) => kind(m) === label) ?? []) : (cells[x]?.items ?? [])
  function events(handle: 'A' | 'B' | 'playhead', label?: string) {
    return {
      onMouseDown: (e: MouseEvent) => {
        if (e.button !== 0) return
        const x = col(e)
        h.pause()
        const group = inLane(x, label)
        if (handle === 'playhead' && group.length > 1) {
          openCluster(group)
          return
        }
        if (label) {
          if (group.length) h.select(group[0])
          return
        }
        frozen.current = current
        setDrag(handle)
        point(x, handle)
      },
      onMouseMove: (e: MouseEvent) => {
        setHover(col(e))
        setHoverLane(label)
      },
      onMouseOut: () => setHover(undefined),
      onMouseDrag: (e: MouseEvent) => {
        const x = col(e)
        setHover(x)
        if (label) {
          const m = inLane(x, label)[0]
          if (m) h.select(m)
        } else point(x, drag ?? handle)
      },
      onMouseUp: finish,
      onMouseDragEnd: finish,
      onMouseScroll: (e: MouseEvent) => {
        e.stopPropagation()
        h.keypress(e.scroll?.direction === 'up' ? '+' : '-')
      },
    }
  }
  const hovered = hover === undefined ? undefined : cells[hover]
  const hoveredMoments = hover === undefined ? [] : inLane(hover, hoverLane)
  const focus = hover === undefined ? h.selected : (hoveredMoments[0] ?? target(hover))
  const hint = stamp(focus.at) + '  ' + kind(focus) + '  ' + focus.label
  const ticks = Math.max(
    1,
    Math.min(Math.floor(size / 31), Math.floor((end - start) / (end - start > 86400000 ? 86400000 : 60000))),
  )
  const labels = Array.from({ length: ticks + 1 }, (_, i) => {
    const d = new Date(start + ((end - start) * i) / ticks)
    return d.toLocaleString(
      undefined,
      end - start > 86400000
        ? { month: 'short', day: 'numeric' }
        : { hour: '2-digit', minute: '2-digit', second: end - start < 60000 ? '2-digit' : undefined, hour12: false },
    )
  })
  const ruler = labels
    .map((label, i) =>
      i === ticks
        ? label
        : fitText(
            label,
            Math.floor(((size - labels[ticks].length) * (i + 1)) / ticks) -
              Math.floor(((size - labels[ticks].length) * i) / ticks),
          ),
    )
    .join('')
  const peak = Math.max(1, ...cells.map((c) => c.items.length))
  const between = (i: number) => a >= 0 && b >= 0 && i >= Math.min(a, b) && i <= Math.max(a, b)
  const lane = (label: string) => (margin ? fitText(' ' + label, margin) : '')
  const pinRow = (name: 'A' | 'B', x: number, color: string) => (
    <box height={1} {...events(name)}>
      <SpanText wrapMode="none" fg={color}>
        {lane(name === 'A' ? 'A start' : 'B end')}
        <span fg={t.dim}>{'─'.repeat(x < 0 ? size : x)}</span>
        {x >= 0 ? '◆' : ''}
        <span fg={t.dim}>{x >= 0 ? '─'.repeat(size - 1 - x) : ''}</span>
      </SpanText>
    </box>
  )
  return (
    <box flexShrink={0} backgroundColor={t.bg}>
      <text fg={t.muted} wrapMode="none">
        {lane('Time') + ruler}
      </text>
      {roomy && pinRow('A', a, t.cyan)}
      <box height={roomy ? 2 : 1} {...events('playhead')}>
        {roomy && (
          <SpanText wrapMode="none" fg={t.muted}>
            {lane('Activity')}
            {cells.map((c, i) => (
              <span key={i} fg={i === head ? accent : c.items.length > 1 ? t.amber : t.cyan}>
                {c.items.length ? '▁▂▃▄▅▆▇█'[Math.floor(7 * Math.sqrt(c.items.length / peak))] : ' '}
              </span>
            ))}
          </SpanText>
        )}
        <SpanText wrapMode="none" fg={t.muted}>
          {lane('Moments')}
          {cells.map((c, i) => {
            const m = c.items[0]
            const color =
              i === head
                ? accent
                : i === hover
                  ? t.text
                  : c.runs.some(failed)
                    ? t.red
                    : c.items.length > 1
                      ? t.amber
                      : m?.kind === 'turn'
                        ? t.violet
                        : m
                          ? t.cyan
                          : c.runs.length
                            ? t.green
                            : t.dim
            return (
              <span key={i} fg={color} bg={between(i) ? t.surface3 : undefined}>
                {i === head
                  ? '▼'
                  : i === hover
                    ? '│'
                    : c.runs.some(failed)
                      ? '!'
                      : c.runs.length && !m
                        ? '✓'
                        : glyph(m, c.items.length)}
              </span>
            )
          })}
        </SpanText>
      </box>
      {lanes.map((name, index) => {
        const color = [t.cyan, t.violet, t.amber, t.green, t.pink][index % 5]
        // Keep sparse tracks cheap in wide terminals by grouping empty runs.
        let last = 0
        const marks = cells.flatMap((_, i) => {
          const group = inLane(i, name)
          if (!group.length) return []
          const gap = ' '.repeat(i - last)
          last = i + 1
          return [
            <span key={i}>
              {gap}
              <span
                fg={group.includes(h.selected!) ? accent : color}
                bg={group.includes(h.selected!) || (hover === i && hoverLane === name) ? t.surface3 : undefined}
              >
                {group.includes(h.selected!) ? '▼' : glyph(group[0], group.length)}
              </span>
            </span>,
          ]
        })
        return (
          <box key={name} height={1} backgroundColor={index % 2 ? t.bg : t.surface} {...events('playhead', name)}>
            <text fg={color} wrapMode="none">
              {lane(name)}
              {marks}
            </text>
          </box>
        )
      })}
      {roomy && pinRow('B', b, t.violet)}
      <box height={1} flexDirection="row">
        <text fg={t.muted}>{lane('Scrub')}</text>
        {h.list.length > 1 && <Scrubber h={h} size={size} theme={t} accent={accent} />}
      </box>
      <text fg={hover === undefined ? t.muted : t.text} wrapMode="none">
        {fitText(
          ' ' +
            (hoveredMoments.length > 1 ? hoveredMoments.length + ' moments · click to expand   ' : '') +
            (hovered?.runs.length ? hovered.runs.length + ' checks   ' : '') +
            hint,
          width,
        )}
      </text>
    </box>
  )
}
