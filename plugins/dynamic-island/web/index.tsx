'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { WebPluginView, WebPluginViewProps, WebPluginWidget } from '../../../components/shell/pluginTypes'
import { PLUGIN_API_VERSION, type PluginViewModule, type PluginWidgetModule } from '../../../lib/plugins/types'
import { webActivityFeed as feed, type ActivityStatus } from '../../../lib/plugins/activityFeed'
import { useObservedTranscripts } from '../../../lib/plugins/observedTranscripts'
import { taskActivities } from '../taskActivities'
import { retainTaskActivities, subscribeActiveSessions } from '../retained'
import { useActivityActions } from '../useActivityActions'
import { webNotifications } from '../../../lib/plugins/notifications'
import { useActivitySource } from '../../../lib/plugins/useActivityFeed'
import { useExpandedActivity } from '../../../lib/plugins/useActivityFeed'
import { dispatchPluginCommand } from '../../../lib/plugins/commandBus'
import { shortenScratchPaths, summarizeActivities } from '../summary'
import './island.css'

const STATUS: Record<ActivityStatus, string> = {
  'needs-input': 'Needs input',
  running: 'Running',
  waiting: 'Waiting',
  error: 'Error',
  success: 'Done',
  info: 'Update',
}

function IslandWidget() {
  const items = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getServerSnapshot)
  useEffect(() => feed.claimPresentation(), [])
  const notices = useSyncExternalStore(webNotifications.subscribe, webNotifications.getSnapshot, webNotifications.getServerSnapshot)
  useActivitySource(
    feed,
    'notifications',
    notices.map((item) => ({ ...item, id: `notification:${item.id}`, source: 'notifications' })),
  )
  const transcripts = useObservedTranscripts('web')
  const lastTaskUpdate = useRef(0)
  const [activeRevision, setActiveRevision] = useState(0)
  useEffect(() => subscribeActiveSessions(() => setActiveRevision((value) => value + 1)), [])
  useEffect(() => {
    // Keep a fixed deadline during a stream so updates cannot starve the summary.
    const timer = setTimeout(
      () => {
        lastTaskUpdate.current = Date.now()
        feed.replaceSource('background-tasks', retainTaskActivities(transcripts, taskActivities(transcripts)))
      },
      Math.max(0, 200 - (Date.now() - lastTaskUpdate.current)),
    )
    return () => clearTimeout(timer)
  }, [transcripts, activeRevision])
  const summary = summarizeActivities(items)
  if (!summary) return null
  return <PillButton summary={summary} />
}

/** Moving bars while something runs, as a playing track has; otherwise a dot. */
function IslandSignal({ status }: { status: ActivityStatus }) {
  return status === 'running' ? (
    <span className="activity-island-bars" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  ) : (
    <span className="activity-island-dot" aria-hidden="true" />
  )
}

const TILE_GLYPH: Record<ActivityStatus, string> = { 'needs-input': '?', running: '▶', waiting: '◷', error: '!', success: '✓', info: 'i' }

/** Below this header width the pill is only its dot and a number. */
const COMPACT_HEADER_PX = 900

function PillButton({ summary }: { summary: NonNullable<ReturnType<typeof summarizeActivities>> }) {
  const button = useRef<HTMLButtonElement>(null)
  const [compact, setCompact] = useState(false)
  useEffect(() => {
    const header = button.current?.closest('.brumby-web-header, .brumby-reader-toolbar')
    if (!header) {
      setCompact(false)
      return
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setCompact(entry.contentRect.width < COMPACT_HEADER_PX)
    })
    observer.observe(header)
    return () => observer.disconnect()
  }, [])
  return (
    <button
      ref={button}
      type="button"
      className="activity-island-pill"
      data-activity-status={summary.status}
      data-compact={compact || undefined}
      aria-label={`Open activity island: ${summary.full}`}
      title={summary.full}
      aria-haspopup="dialog"
      onClick={() => dispatchPluginCommand('activity-island')}
    >
      <IslandSignal status={summary.status} />
      <span className="activity-island-title">{compact ? summary.count : summary.label}</span>
      {!compact && summary.brief !== summary.label ? <span className="activity-island-more">{summary.brief.slice(summary.label.length)}</span> : null}
    </button>
  )
}

function IslandSurface({ services, close }: WebPluginViewProps) {
  const items = useExpandedActivity(feed)
  useEffect(() => webNotifications.hold(), [])
  const actions = useActivityActions({
    feed,
    notifications: webNotifications,
    control: services['activity-control'],
    navigation: services['session-navigation'],
    close,
  })
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    const previous = document.activeElement
    const outside = (event: MouseEvent) => {
      if (event.target === node) close()
    }
    node?.addEventListener('click', outside)
    node?.showModal()
    // Grow out of the notch: same centre, from its size. Without one (opened from
    // the palette) the panel hangs from the top centre of the window.
    const pill = document.querySelector('.activity-island-pill')?.getBoundingClientRect()
    // A resized window leaves the notch's position meaningless; the stylesheet's centring takes over.
    const recentre = () => {
      node?.removeAttribute('data-from-notch')
    }
    window.addEventListener('resize', recentre)
    if (node && pill) {
      const width = node.offsetWidth
      const left = Math.max(8, Math.min(pill.left + pill.width / 2 - width / 2, window.innerWidth - width - 8))
      node.style.setProperty('--island-left', `${left}px`)
      node.style.setProperty('--island-from-left', `${Math.max(0, pill.left - left)}px`)
      node.style.setProperty('--island-from-right', `${Math.max(0, left + width - pill.right)}px`)
      node.style.setProperty('--island-from-height', `${pill.height}px`)
      node.setAttribute('data-from-notch', '')
    }
    return () => {
      window.removeEventListener('resize', recentre)
      node?.removeEventListener('click', outside)
      node?.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [close])
  return (
    <dialog
      ref={dialog}
      className="activity-island-dialog"
      aria-label="Activity island"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <section className="activity-island-panel">
        <header>
          <strong>Activity</strong>
          <span>{items.length}</span>
          {items.length > 0 ? (
            <button type="button" className="activity-island-dismiss-all" onClick={actions.dismissAll}>
              Dismiss all
            </button>
          ) : null}
          <button type="button" autoFocus onClick={close} aria-label="Close activity island">
            ×
          </button>
        </header>
        {items.length === 0 ? <p className="activity-island-empty">All quiet. New activity will appear here.</p> : null}
        <ul>
          {items.map((item) => (
            <li key={item.id} data-activity-status={item.status}>
              <span className="activity-island-tile" aria-hidden="true">
                {TILE_GLYPH[item.status]}
              </span>
              <div className="activity-island-body">
                <div className="activity-island-row-title" title={item.title}>
                  {shortenScratchPaths(item.title)}
                </div>
                <div className="activity-island-detail" title={item.detail}>
                  {STATUS[item.status]}
                  {item.detail && item.detail !== STATUS[item.status] && item.detail !== item.title ? ` · ${shortenScratchPaths(item.detail)}` : ''}
                </div>
                {item.progress !== undefined ? <progress aria-label={`${item.title} progress`} value={item.progress} max={1} /> : null}
                <div className="activity-island-actions">
                  {actions.buttons(item).map((button) => (
                    <button
                      key={button.id}
                      type="button"
                      data-tone={button.armed ? 'danger' : button.tone}
                      disabled={button.busy}
                      onBlur={button.armed ? actions.disarm : undefined}
                      onClick={button.press}
                    >
                      {button.armed ? `Confirm: ${button.label}` : button.busy ? `${button.label}…` : button.label}
                    </button>
                  ))}
                  {actions.status?.itemId === item.id ? (
                    <span
                      role={actions.status.failed ? 'alert' : 'status'}
                      className={actions.status.failed ? 'activity-island-error' : 'activity-island-done'}
                    >
                      {actions.status.text}
                    </span>
                  ) : null}
                </div>
              </div>
              {item.status === 'running' ? <IslandSignal status={item.status} /> : null}
              <button type="button" className="activity-island-dismiss" aria-label={`Dismiss ${item.title}`} onClick={() => actions.dismiss(item)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      </section>
    </dialog>
  )
}

export const widgets: PluginWidgetModule<WebPluginWidget> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'dynamic-island', widgets: { island: IslandWidget } }
export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'dynamic-island',
  views: { 'activity-island': IslandSurface },
}
