/** @jsxImportSource @opentui/react */
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { AnimatedCells, CellHost, useWindowVisible, KeyHints, SEGMENT_CAPS, useTuiIcons } from '../../../tui/opentui/shell/sdk'
import { PLUGIN_API_VERSION, type PluginViewModule, type PluginWidgetModule } from '../../../lib/plugins/types'
import { tuiActivityFeed as feed } from '../../../lib/plugins/activityFeed'
import { observeTranscripts, type ObservedTranscript } from '../../../lib/plugins/observedTranscripts'
import type { ActivityInput, ActivityStatus } from '../../../lib/plugins/activityFeed'
import { retainTaskActivities, subscribeActiveSessions } from '../retained'
import { useActivityActions } from '../useActivityActions'
import { shortenScratchPaths, summarizeActivities } from '../summary'
import { getLoadingProviders, getServerLoadingProviders, providerLoadingLabel, subscribeLoadingProviders } from '../../../lib/providerLoading'
import { taskActivities } from '../taskActivities'
import { tuiNotifications } from '../../../lib/plugins/notifications'
import { useActivitySource } from '../../../lib/plugins/useActivityFeed'
import { useExpandedActivity } from '../../../lib/plugins/useActivityFeed'
import {
  fitText,
  MODAL_CONTENT_Z_INDEX,
  type TuiPluginView,
  type TuiPluginViewProps,
  type TuiPluginWidget,
  type TuiPluginWidgetProps,
} from '../../../tui/opentui/shell/sdk'
import { toBmpSafe } from '../../../tui/opentui/shell/sdk'

const statusLabels: Record<ActivityStatus, string> = {
  'needs-input': 'Needs input',
  error: 'Error',
  running: 'Running',
  waiting: 'Waiting',
  success: 'Done',
  info: 'Update',
}
/** The island is black in every theme, as the Mac's is, so its colours are its own. */
const ISLAND = { bg: '#000000', raised: '#1c1c1e', chip: '#2c2c2e', text: '#ffffff', dim: '#9a9aa0', bars: '#ff9f0a' } as const
const statusColors: Record<ActivityStatus, string> = {
  'needs-input': '#ffb340',
  error: '#ff5f57',
  running: '#0a84ff',
  waiting: '#ffb340',
  success: '#32d74b',
  info: '#8e8e93',
}
/** Distinct per state, so the tile reads without its colour. */
const tileGlyphs: Record<ActivityStatus, string> = { 'needs-input': '?', error: '!', running: '▶', waiting: '…', success: '✓', info: 'i' }
const BAR_FRAMES = ['▂▅▃▆', '▅▂▆▃', '▃▆▂▅', '▆▃▅▂'] as const
const BAR_FRAME_MS = 400
const BAR_LOOKS = BAR_FRAMES.map((bars) => ({ text: ` ${bars} `, fg: ISLAND.bars }))
/** Coalesce streaming changes into one summary per second. */
const TASK_SUMMARY_MS = 1000
const expandedListeners = new Set<() => void>()
let expandedCount = 0
const isExpanded = () => expandedCount > 0
function subscribeExpanded(listener: () => void) {
  expandedListeners.add(listener)
  return () => {
    expandedListeners.delete(listener)
  }
}
function claimExpanded() {
  expandedCount++
  for (const listener of expandedListeners) listener()
  return () => {
    expandedCount--
    for (const listener of expandedListeners) listener()
  }
}

function IslandWidget({ theme, width, runCommand }: TuiPluginWidgetProps) {
  const icons = useTuiIcons()
  const items = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getServerSnapshot)
  const expanded = useSyncExternalStore(subscribeExpanded, isExpanded, () => false)
  const [hovered, setHovered] = useState(false)
  useEffect(() => feed.claimPresentation(), [])
  const notices = useSyncExternalStore(tuiNotifications.subscribe, tuiNotifications.getSnapshot, tuiNotifications.getServerSnapshot)
  useActivitySource(
    feed,
    'notifications',
    notices.map((item) => ({ ...item, id: `notification:${item.id}`, source: 'notifications' })),
  )
  useEffect(() => {
    // Under a millisecond for the longest transcripts, so it is done here: a worker for it kept a 22MB process awake.
    let observed: readonly ObservedTranscript[] = []
    let summary: readonly ActivityInput[] = []
    let timer: ReturnType<typeof setTimeout> | undefined
    const publish = () => feed.replaceSource('background-tasks', retainTaskActivities(observed, summary))
    const summarize = () => {
      timer = undefined
      observed = transcripts.read()
      summary = taskActivities(observed.map((entry) => ({ ...entry, persisted: entry.taskSnapshot ?? entry.persisted })))
      publish()
    }
    const transcripts = observeTranscripts('tui', () => {
      timer ??= setTimeout(summarize, TASK_SUMMARY_MS)
    })
    timer = setTimeout(summarize, 200)
    // A session that stops running gives up the rows kept for it.
    const unsubscribe = subscribeActiveSessions(publish)
    return () => {
      unsubscribe()
      transcripts.unsubscribe()
      clearTimeout(timer)
    }
  }, [])
  const providers = useSyncExternalStore(subscribeLoadingProviders, getLoadingProviders, getServerLoadingProviders)
  useActivitySource(
    feed,
    'provider-startup',
    providers.map((provider) => ({ id: `provider:${provider}`, source: 'provider-startup', title: providerLoadingLabel(provider), status: 'running' })),
  )
  const summary = summarizeActivities(items)
  if (!summary) return null
  // Keep the reserved header row while the panel, which hangs over it, is open.
  if (expanded) return <box height={1} flexShrink={0} />
  const fill = hovered ? ISLAND.raised : ISLAND.bg
  const colour = statusColors[summary.status]
  const roomy = width >= 22
  const label = roomy ? (width >= summary.brief.length + 12 ? summary.brief : summary.label) : width >= 8 ? String(summary.count) : ''
  const pad = roomy ? '  ' : ' '
  // A Nerd Font set rounds both ends of the island. Standard rounds off the bottom corners
  // of a notch with quadrant blocks.
  const caps = icons.nerd ? SEGMENT_CAPS.diamond : { left: '▜', right: '▛' }
  return (
    <box
      id="activity-island-compact"
      height={1}
      maxWidth={width}
      flexShrink={0}
      flexDirection="row"
      overflow="hidden"
      onMouseOver={() => setHovered(true)}
      onMouseOut={() => setHovered(false)}
      onMouseDown={(event) => {
        if (event.button === 0) {
          event.stopPropagation()
          setHovered(false)
          runCommand?.('activity-island')
        }
      }}
    >
      {width >= 8 ? (
        <text fg={fill} flexShrink={0} selectable={false}>
          {caps.left}
        </text>
      ) : null}
      <box height={1} minWidth={0} flexShrink={1} flexDirection="row" backgroundColor={fill}>
        <text fg={summary.status === 'running' ? ISLAND.bars : colour} flexShrink={0} wrapMode="none" selectable={false}>
          {summary.status === 'running' ? `${width >= 8 ? pad : ''}${BAR_FRAMES[0]}` : `${width >= 8 ? pad : ''}${icons.g('●')}`}
        </text>
        {label ? (
          <text
            fg={summary.status === 'needs-input' || summary.status === 'error' ? colour : ISLAND.text}
            flexShrink={1}
            minWidth={0}
            wrapMode="none"
            truncate
            selectable={false}
          >
            <b>{` ${label}`}</b>
          </text>
        ) : null}
        {width >= 8 ? (
          <text flexShrink={0} selectable={false}>
            {pad}
          </text>
        ) : null}
      </box>
      {width >= 8 ? (
        <text fg={fill} flexShrink={0} selectable={false}>
          {caps.right}
        </text>
      ) : null}
    </box>
  )
}

function IslandSurface({ services, theme, width, height, registerKeys, close }: TuiPluginViewProps) {
  const items = useExpandedActivity(feed)
  useLayoutEffect(claimExpanded, [])
  useEffect(() => tuiNotifications.hold(), [])
  const windowVisible = useWindowVisible()
  const [cursor, setCursor] = useState(0)
  const actions = useActivityActions({
    feed,
    notifications: tuiNotifications,
    control: services['activity-control'],
    navigation: services['session-navigation'],
    close,
  })
  const { status } = actions
  const selected = Math.min(cursor, Math.max(0, items.length - 1))
  const popWidth = Math.max(1, Math.min(width - 2, 72))
  const inner = Math.max(0, popWidth - 2)
  const move = (index: number) => {
    setCursor(Math.max(0, Math.min(items.length - 1, index)))
    actions.disarm()
  }
  useEffect(() => {
    registerKeys((key) => {
      const item = items[selected]
      const pressed = key.shift && key.sequence?.length === 1 ? key.sequence.toUpperCase() : key.sequence
      const button = item && !key.ctrl && pressed ? actions.buttons(item).find((entry) => entry.key === pressed) : undefined
      if (key.name === 'escape') {
        if (actions.armed) actions.disarm()
        else close()
      } else if (button) button.press()
      // Enter only ever opens, so one stray key cannot approve.
      else if (key.name === 'return' || key.sequence === 'o') actions.open(item)
      else if (key.name === 'down') move(selected + 1)
      else if (key.name === 'up') move(selected - 1)
      else if (pressed === 'D' && !key.ctrl) actions.dismissAll()
      else if (key.name === 'delete' || key.name === 'backspace' || key.sequence === 'd') {
        if (item) actions.dismiss(item)
      } else actions.disarm()
      return true
    })
    return () => registerKeys(null)
  })
  // The selected row's buttons, wrapped to the panel.
  const current = items[selected]
  const buttons = !current
    ? []
    : [
        ...actions.buttons(current).map((button) => ({
          id: button.id,
          tone: button.armed ? ('danger' as const) : button.tone,
          press: button.press,
          label: toBmpSafe(
            button.armed
              ? `${button.key} again: ${button.label}`
              : button.id === 'open'
                ? `⏎ ${button.label}`
                : button.key
                  ? `${button.key} ${button.label}`
                  : button.label,
          ),
        })),
        { id: 'dismiss', tone: undefined, label: 'd Dismiss', press: () => actions.dismiss(current) },
      ]
  const lines: (typeof buttons)[] = []
  let used = inner
  for (const button of buttons) {
    const size = Math.min(inner - 3, button.label.length + 2) + 1
    if (used + size > inner - 3) {
      lines.push([])
      used = 0
    }
    lines[lines.length - 1]!.push(button)
    used += size
  }
  // A row has a second line only when it has more to say than its title and tile do.
  const rowsOf = items.map((item) => {
    const label = statusLabels[item.status]
    const raw = item.detail?.replace(/\s+/g, ' ').trim() ?? ''
    const title = item.title.replace(/\s+/g, ' ').trim()
    const description = raw === title || raw.toLowerCase().replace(/-/g, ' ') === label.toLowerCase() ? '' : shortenScratchPaths(raw)
    const progress = item.progress !== undefined ? `${Math.round(item.progress * 100)}%` : ''
    const second = description || progress ? [item.status === 'info' ? '' : label, progress, description].filter(Boolean).join(' · ') : ''
    return { item, title: shortenScratchPaths(title), second }
  })
  // Title row, footer and the rounded bottom edge surround the rows.
  const room = Math.max(1, height - 3 - lines.length)
  const rowHeight = (index: number) => (rowsOf[index]!.second ? 2 : 1)
  let start = selected
  let taken = rowsOf.length ? rowHeight(selected) : 0
  while (start > 0 && taken + rowHeight(start - 1) <= room) taken += rowHeight(--start)
  let end = selected + 1
  while (end < rowsOf.length && taken + rowHeight(end) <= room) taken += rowHeight(end++)
  const visible = rowsOf.slice(start, end)
  const bodyHeight = visible.length ? taken + lines.length : 1
  const panelHeight = Math.min(height - 1, bodyHeight + 2)
  const left = Math.max(0, Math.floor((width - popWidth) / 2))
  return (
    <box
      id="activity-island-expanded"
      position="absolute"
      top={0}
      left={left}
      width={popWidth}
      height={panelHeight + 1}
      zIndex={MODAL_CONTENT_Z_INDEX}
      flexDirection="column"
    >
      <box height={panelHeight} flexShrink={0} backgroundColor={ISLAND.bg} flexDirection="column" overflow="hidden" paddingX={1}>
        <box height={1} flexShrink={0} flexDirection="row" justifyContent="space-between">
          <text fg={ISLAND.text} wrapMode="none" selectable={false}>
            <b>{` Activity · ${items.length}`}</b>
          </text>
          <box flexShrink={0} flexDirection="row">
            {items.length > 0 ? (
              <box
                id="activity-island-dismiss-all"
                flexShrink={0}
                onMouseDown={(event) => {
                  if (event.button === 0) {
                    event.stopPropagation()
                    actions.dismissAll()
                  }
                }}
              >
                <text fg={ISLAND.dim} selectable={false}>
                  {'D dismiss all  '}
                </text>
              </box>
            ) : null}
            <box
              id="activity-island-close"
              flexShrink={0}
              onMouseDown={(event) => {
                if (event.button === 0) {
                  event.stopPropagation()
                  close()
                }
              }}
            >
              <text fg={ISLAND.dim} selectable={false}>
                {'× '}
              </text>
            </box>
          </box>
        </box>
        {items.length === 0 ? <text fg={ISLAND.dim}> All quiet.</text> : null}
        {visible.map(({ item, title, second }, index) => {
          const active = start + index === selected
          const running = item.status === 'running'
          const background = active ? ISLAND.raised : ISLAND.bg
          return (
            <box
              key={item.id}
              height={(second ? 2 : 1) + (active ? lines.length : 0)}
              flexShrink={0}
              flexDirection="column"
              backgroundColor={background}
              onMouseDown={(event) => {
                if (event.button === 0) {
                  event.stopPropagation()
                  if (active) actions.open(item)
                  else move(start + index)
                }
              }}
            >
              <box height={1} flexShrink={0} flexDirection="row">
                <text fg={active ? ISLAND.text : background} flexShrink={0} selectable={false}>
                  {active ? '›' : ' '}
                </text>
                <text bg={statusColors[item.status]} fg={ISLAND.bg} flexShrink={0} wrapMode="none" selectable={false}>
                  <b>{` ${toBmpSafe(tileGlyphs[item.status])} `}</b>
                </text>
                <text fg={ISLAND.text} flexGrow={1} flexShrink={1} minWidth={0} wrapMode="none" truncate selectable={false}>{` ${toBmpSafe(title)}`}</text>
                {running ? (
                  <box flexShrink={0}>
                    <CellHost>
                      <text fg={ISLAND.bars} wrapMode="none" selectable={false}>
                        {BAR_LOOKS[0]!.text}
                      </text>
                      <AnimatedCells frames={BAR_LOOKS} periodMs={BAR_FRAME_MS} active={windowVisible} />
                    </CellHost>
                  </box>
                ) : null}
              </box>
              {second ? <text fg={ISLAND.dim} wrapMode="none" truncate selectable={false}>{`     ${toBmpSafe(second)}`}</text> : null}
              {active
                ? lines.map((line, row) => (
                    <box key={row} height={1} flexShrink={0} flexDirection="row" paddingLeft={5}>
                      {line.map((button) => (
                        <box
                          key={button.id}
                          id={`activity-action-${button.id}`}
                          flexShrink={0}
                          flexDirection="row"
                          marginRight={1}
                          backgroundColor={button.tone === 'primary' ? ISLAND.text : ISLAND.chip}
                          onMouseDown={(event) => {
                            if (event.button === 0) {
                              event.stopPropagation()
                              button.press()
                            }
                          }}
                        >
                          <text
                            fg={button.tone === 'danger' ? statusColors.error : button.tone === 'primary' ? ISLAND.bg : ISLAND.text}
                            wrapMode="none"
                            selectable={false}
                          >{` ${button.label.length > inner - 8 ? fitText(button.label, Math.max(1, inner - 8)) : button.label} `}</text>
                        </box>
                      ))}
                    </box>
                  ))
                : null}
            </box>
          )
        })}
        {status ? (
          <text fg={status.failed ? statusColors.error : statusColors.success} wrapMode="none" selectable={false}>
            {fitText(` ${status.text}`, Math.max(0, inner - 2))}
          </text>
        ) : (
          <box paddingLeft={1} flexShrink={0}>
            <KeyHints
              hint={actions.armed ? 'Press again to confirm · Esc cancels' : '↑↓ select · Esc close'}
              theme={theme}
              fg={ISLAND.dim}
              keyFg={ISLAND.text}
              width={Math.max(1, inner - 3)}
            />
          </box>
        )}
      </box>
      <text fg={ISLAND.bg} height={1} flexShrink={0} wrapMode="none" selectable={false}>{`▝${'▀'.repeat(Math.max(0, popWidth - 2))}▘`}</text>
    </box>
  )
}

export const widgets: PluginWidgetModule<TuiPluginWidget> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'dynamic-island', widgets: { island: IslandWidget } }
export const module: PluginViewModule<TuiPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'dynamic-island',
  views: { 'activity-island': IslandSurface },
}
