/** @jsxImportSource @opentui/react */
import { modAppStore } from '../../../lib/plugins/modApp'
// A TUI shell slot for plugin widgets. The corner is a column at the top-right
// that sizes to what its widgets draw, so an empty slot covers no cells and
// takes no clicks. Each widget has its own error boundary.
import { tuiPlanReview } from './planReviewService'
import { tuiProof } from './proofService'
import { tuiFocus } from './focusService'
import { tuiSchedules } from './schedulesService'
import { tuiNotifications } from '../../../lib/plugins/notifications'
import { tuiActivityFeed } from '../../../lib/plugins/activityFeed'
import React, { memo, useEffect, useSyncExternalStore } from 'react'
import { usePluginWidgets } from '../../../lib/plugins/usePluginWidgets'
import { useLocalPluginWidgets } from '../../../lib/plugins/useLocalPluginWidgets'
import { fitText } from '../textLayout'
import type { PluginWidgetSlot } from '../../../lib/plugins/types'
import type { TuiThemePalette } from '../../theme'
import { tuiPluginWidgets } from './widgetPlugins'
import type { LoadedPluginWidget } from '../../../lib/plugins/usePluginWidgets'
import type { TuiPluginWidget, TuiPluginWidgetProps } from './pluginTypes'

class WidgetBoundary extends React.Component<{ id: string; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error) { console.error(`Plugin widget ${this.props.id} failed:`, error) }
  render() { return this.state.failed ? null : this.props.children }
}

export const CORNER_WIDGET_MAX_WIDTH = 76

/** Cells for the activity capsule inside the bar: its longest summary, or just a count when narrow. */
const centerCells = (width: number) => width >= 100 ? 24 : 10
const hasActivity = () => tuiActivityFeed.getSnapshot().length > 0

/** A reserved shell row, never an overlay over reader headers or prompts. */
export function TopBarWidgetHost({ widgets, center, ...props }: Omit<TuiPluginWidgetProps, 'slot' | 'center'> & {
  widgets: readonly LoadedPluginWidget<TuiPluginWidget>[]
  /** The top-center widgets, when a widget in this row leaves room for them. */
  center?: React.ReactNode
}) {
  // Only whether there is anything to show, so activity updates do not redraw the bar.
  const active = useSyncExternalStore(tuiActivityFeed.subscribe, hasActivity, () => false)
  if (!widgets.length) return null
  const width = Math.floor(props.width / widgets.length)
  const centerHost = center ? widgets.find(widget => widget.hostsCenter) : undefined
  return <box id="plugin-widget-slot:top-bar" width={props.width} height={1} flexShrink={0} flexDirection="row" overflow="hidden">
    {widgets.map(widget => { const { pluginId, id, view: Widget } = widget; return <WidgetBoundary key={`${pluginId}:${id}`} id={`${pluginId}:${id}`}>
      <Widget {...props} services={{ notifications: tuiNotifications.service, ...props.services }} width={width} height={1} slot="top-bar"
        center={widget === centerHost ? { node: center, width: active ? centerCells(width) : 0 } : undefined} />
    </WidgetBoundary> })}
  </box>
}

export const PluginWidgetHost = memo(function PluginWidgetHost({ slot, theme, width, height, zIndex, runCommand, reserveRows = false, inline = false, onRowsChange }: {
  slot: PluginWidgetSlot
  theme: TuiThemePalette
  width: number
  height: number
  zIndex: number
  runCommand?: (id: string) => void
  /** Centered widgets can sit in a dedicated row when there is navigation below them. */
  reserveRows?: boolean
  /** Drawn inside another row's one-line gap: `width` is that gap. */
  inline?: boolean
  onRowsChange?: (rows: number) => void
}) {
  const app = useSyncExternalStore(modAppStore.subscribe, modAppStore.getSnapshot, modAppStore.getSnapshot)
  const repository = app.cwd ? { cwd: app.cwd, sessionId: null } : undefined
  const widgets = usePluginWidgets('tui', tuiPluginWidgets, slot)
  // Mods' widgets are content from their server module; the shell draws them.
  const local = useLocalPluginWidgets(slot !== 'top-bar', slot === 'top-bar' ? undefined : slot)
  // A box emptied to no height reports no size change, so the last row it took has to be given back here.
  const empty = widgets.length === 0 && local.length === 0
  useEffect(() => { if (empty) onRowsChange?.(0) }, [empty, onRowsChange])
  if (empty && !onRowsChange) return null
  if (inline) return <box id={`plugin-widget-slot:${slot}`} width={width} height={1} flexShrink={0} flexDirection="row" justifyContent="center" overflow="hidden">
    {widgets.map(({ pluginId, id, view: Widget }) => (
      <WidgetBoundary key={`${pluginId}:${id}`} id={`${pluginId}:${id}`}>
        <Widget services={{ notifications: tuiNotifications.service, 'plan-review': tuiPlanReview, proof: tuiProof, schedules: tuiSchedules, 'focus-mode': tuiFocus, repository }} runCommand={runCommand} slot={slot} theme={theme} width={width} height={height} />
      </WidgetBoundary>
    ))}
  </box>
  const slotWidth = Math.max(1, Math.min(width - 4, slot === 'top-center' ? 56 : CORNER_WIDGET_MAX_WIDTH))
  const localCards = local.map(entry => {
    const tone = entry.tone === 'error' ? theme.red : entry.tone === 'warning' ? theme.amber : entry.tone === 'success' ? theme.green : theme.cyan
    return <box key={`local:${entry.pluginId}:${entry.id}`} id={`plugin-widget:${entry.pluginId}:${entry.id}`} width={slotWidth} border borderStyle="single" borderColor={tone}
      backgroundColor={theme.surface} flexDirection="column" paddingX={1} title={` ${fitText(entry.title, slotWidth - 6)} `} titleColor={tone}>
      {entry.lines.map((line, index) => <text key={index} fg={theme.text} wrapMode="none" selectable={false}>{fitText(line, slotWidth - 4) || ' '}</text>)}
    </box>
  })
  if (slot === 'viewport') return <>
    {widgets.map(({ pluginId, id, view: Widget }) => <WidgetBoundary key={`${pluginId}:${id}`} id={`${pluginId}:${id}`}><Widget services={{ notifications: tuiNotifications.service, 'plan-review': tuiPlanReview, proof: tuiProof, schedules: tuiSchedules, 'focus-mode': tuiFocus, repository }} slot={slot} theme={theme} width={width} height={height} zIndex={zIndex} runCommand={runCommand} /></WidgetBoundary>)}
    {localCards.length ? <box id="plugin-widget-slot:viewport-local" position="absolute" top={1} left={Math.max(0, width - slotWidth - 2)} width={slotWidth} zIndex={zIndex} flexDirection="column">{localCards}</box> : null}
  </>
  return (
    <box id={`plugin-widget-slot:${slot}`} position={reserveRows ? 'relative' : 'absolute'}
      top={slot === 'top-center' ? 0 : 1} left={slot === 'top-center' ? Math.max(0, Math.floor((width - slotWidth) / 2)) : Math.max(0, width - slotWidth - 2)}
      width={slotWidth} zIndex={zIndex} flexShrink={0} flexDirection="column" alignItems={slot === 'top-center' ? 'center' : undefined}
      maxHeight={reserveRows ? Math.max(1, height - 9) : undefined} overflow={reserveRows ? 'hidden' : 'visible'}
      // An empty host (the island draws nothing when idle) still lays out a row; it must reserve none.
      onSizeChange={onRowsChange && function () { onRowsChange(this.getChildren().length ? this.height : 0) }}>
      {widgets.map(({ pluginId, id, view: Widget }) => (
        <WidgetBoundary key={`${pluginId}:${id}`} id={`${pluginId}:${id}`}>
          <Widget services={{ notifications: tuiNotifications.service, 'plan-review': tuiPlanReview, proof: tuiProof, schedules: tuiSchedules, 'focus-mode': tuiFocus, repository }} runCommand={runCommand} slot={slot} theme={theme} width={slotWidth} height={height} />
        </WidgetBoundary>
      ))}
      {localCards}
    </box>
  )
})
