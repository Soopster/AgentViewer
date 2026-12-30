/** @jsxImportSource @opentui/react */
import { drawn } from '../cell'
import { steady } from '../../../lib/plugins/steady'
import { useOfferedServices } from './liveServices'
import { useAppValue } from '../../../lib/plugins/useAppValue'
// A TUI shell slot for plugin widgets. The corner is a column at the top-right
// that sizes to what its widgets draw, so an empty slot covers no cells and
// takes no clicks. Each widget has its own error boundary.
import { tuiPlanReview } from './planReviewService'
import { tuiProof } from './proofService'
import { tuiFocus } from './focusService'
import { tuiSchedules } from './schedulesService'
import { tuiNotifications } from '../../../lib/plugins/notifications'
import React, { memo, useEffect } from 'react'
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
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error) {
    console.error(`Plugin widget ${this.props.id} failed:`, error)
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

/** A plugin's widget, rendered only when what it is given changes. */
const steadyWidget = (view: TuiPluginWidget) => steady(view as unknown as React.ComponentType<TuiPluginWidgetProps>, ['runCommand'])

export const CORNER_WIDGET_MAX_WIDTH = 76

/** Reserves the rows drawn by the top-bar widgets. */
export const TopBarWidgetHost = memo(function TopBarWidgetHost({
  widgets,
  onRowsChange,
  services: provided,
  ...props
}: Omit<TuiPluginWidgetProps, 'slot' | 'services'> & {
  services?: { readonly [id: string]: unknown }
  widgets: readonly LoadedPluginWidget<TuiPluginWidget>[]
  onRowsChange: (rows: number) => void
}) {
  const offered = useOfferedServices(provided, () => true) as TuiPluginWidgetProps['services']
  if (!widgets.length) return null
  const width = Math.floor(props.width / widgets.length)
  return (
    <box
      id="plugin-widget-slot:top-bar"
      width={props.width}
      minHeight={1}
      maxHeight={props.height}
      flexShrink={0}
      flexDirection="row"
      overflow="hidden"
      onSizeChange={function () {
        onRowsChange(this.height)
      }}
    >
      {widgets.map((widget) => {
        const { pluginId, id } = widget,
          Widget = steadyWidget(widget.view)
        return (
          <WidgetBoundary key={`${pluginId}:${id}`} id={`${pluginId}:${id}`}>
            <Widget {...props} services={{ notifications: tuiNotifications.service, ...offered }} width={width} slot="top-bar" />
          </WidgetBoundary>
        )
      })}
    </box>
  )
})

/** Inline widgets share one existing composer row and yield most of it to status and hints. */
export const ComposerStatusWidgetHost = memo(function ComposerStatusWidgetHost({
  theme,
  width,
  hintWidth = 0,
  runCommand,
}: {
  theme: TuiThemePalette
  width: number
  hintWidth?: number
  runCommand?: (id: string) => void
}) {
  const widgets = usePluginWidgets('tui', tuiPluginWidgets, 'composer-status')
  if (!widgets.length) return null
  // Keep the complete shortcut run and a small stats area. The widget takes
  // its space from the padded stats side, where the layout can shrink first.
  const available = width - hintWidth - 8 - widgets.length
  const widgetWidth = Math.min(32, Math.floor((width - 1) / (2 * widgets.length + 1)), Math.floor(available / widgets.length))
  if (widgetWidth < 7) return null
  return (
    <box id="plugin-widget-slot:composer-status" flexShrink={0} flexDirection="row" height={1} marginLeft={1} gap={1}>
      {widgets.map(({ pluginId, id, view }) => {
        const Widget = steadyWidget(view)
        return (
          <WidgetBoundary key={`${pluginId}:${id}`} id={`${pluginId}:${id}`}>
            <Widget theme={theme} width={widgetWidth} height={1} slot="composer-status" runCommand={runCommand} />
          </WidgetBoundary>
        )
      })}
    </box>
  )
})

export const PluginWidgetHost = memo(function PluginWidgetHost({
  slot,
  theme,
  width,
  height,
  zIndex,
  runCommand,
  reserveRows = false,
  onRowsChange,
}: {
  slot: Exclude<PluginWidgetSlot, 'composer-status'>
  theme: TuiThemePalette
  width: number
  height: number
  zIndex: number
  runCommand?: (id: string) => void
  /** Local widget cards can sit in dedicated rows when there is navigation below them. */
  reserveRows?: boolean
  onRowsChange?: (rows: number) => void
}) {
  const cwd = useAppValue((app) => app.cwd)
  const repository = cwd ? { cwd, sessionId: null } : undefined
  const widgets = usePluginWidgets('tui', tuiPluginWidgets, slot)
  // Mods' widgets are content from their server module; the shell draws them.
  const local = useLocalPluginWidgets(slot !== 'top-bar', slot === 'top-bar' ? undefined : slot)
  const centered = slot === 'top-center'
  // A box emptied to no height reports no size change, so the last row it took has to be given back here.
  const emptyCards = local.length === 0 && (centered || widgets.length === 0)
  useEffect(() => {
    if (emptyCards || !reserveRows) onRowsChange?.(0)
  }, [emptyCards, reserveRows, onRowsChange])
  if (widgets.length === 0 && local.length === 0) return null
  const slotWidth = Math.max(1, Math.min(width - 4, centered ? 56 : CORNER_WIDGET_MAX_WIDTH))
  const widgetWidth = centered ? Math.min(width, width >= 100 ? 24 : 10) : slot === 'viewport' ? width : slotWidth
  const views = widgets.map(({ pluginId, id, view }) => {
    const Widget = steadyWidget(view)
    return (
      <WidgetBoundary key={`${pluginId}:${id}`} id={`${pluginId}:${id}`}>
        <Widget
          services={{
            notifications: tuiNotifications.service,
            'plan-review': tuiPlanReview,
            proof: tuiProof,
            schedules: tuiSchedules,
            'focus-mode': tuiFocus,
            repository,
          }}
          runCommand={runCommand}
          slot={slot}
          theme={theme}
          width={widgetWidth}
          height={height}
          zIndex={slot === 'viewport' ? zIndex : undefined}
        />
      </WidgetBoundary>
    )
  })
  const localCards = local.map((entry) => {
    const tone = entry.tone === 'error' ? theme.red : entry.tone === 'warning' ? theme.amber : entry.tone === 'success' ? theme.green : theme.cyan
    return (
      <box
        key={`local:${entry.pluginId}:${entry.id}`}
        id={`plugin-widget:${entry.pluginId}:${entry.id}`}
        width={slotWidth}
        border
        borderStyle="single"
        borderColor={tone}
        backgroundColor={theme.surface}
        flexDirection="column"
        paddingX={1}
        title={` ${fitText(entry.title, slotWidth - 6)} `}
        titleColor={tone}
      >
        {entry.lines.map((line, index) => (
          <text key={index} fg={theme.text} wrapMode="none" selectable={false}>
            {fitText(line, slotWidth - 4) || ' '}
          </text>
        ))}
      </box>
    )
  })
  if (slot === 'viewport')
    return (
      <>
        {views}
        {localCards.length ? (
          <box
            id="plugin-widget-slot:viewport-local"
            position="absolute"
            top={1}
            left={Math.max(0, width - slotWidth - 2)}
            width={slotWidth}
            zIndex={zIndex}
            flexDirection="column"
          >
            {localCards}
          </box>
        ) : null}
      </>
    )
  return (
    <>
      {centered && widgets.length > 0 ? (
        <box
          id="plugin-widget-slot:top-center"
          position="absolute"
          top={0}
          alignSelf="center"
          maxWidth={widgetWidth}
          zIndex={zIndex}
          flexDirection="column"
          alignItems="center"
        >
          {views}
        </box>
      ) : null}
      {!emptyCards ? (
        <box
          id={centered ? 'plugin-widget-slot:top-center-local' : `plugin-widget-slot:${slot}`}
          position={reserveRows ? 'relative' : 'absolute'}
          top={centered ? 0 : 1}
          left={centered ? Math.max(0, Math.floor((width - slotWidth) / 2)) : Math.max(0, width - slotWidth - 2)}
          width={slotWidth}
          zIndex={centered ? zIndex - 1 : zIndex}
          flexShrink={0}
          flexDirection="column"
          alignItems={centered ? 'center' : undefined}
          maxHeight={reserveRows ? Math.max(1, height - 9) : undefined}
          overflow={reserveRows ? 'hidden' : 'visible'}
          onSizeChange={
            reserveRows && onRowsChange
              ? function () {
                  onRowsChange(this.height)
                }
              : undefined
          }
        >
          {centered ? null : views}
          {localCards}
        </box>
      ) : null}
    </>
  )
})
