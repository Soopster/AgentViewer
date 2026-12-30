'use client'
import { steady } from '@/lib/plugins/steady'
import { createPortal } from 'react-dom'
import { useHeaderSlot } from './headerSlot'

import { useAppValue } from '../../lib/plugins/useAppValue'
import { webPlanReview } from './planReviewService'
import { webProof } from './proofService'
import { webFocus } from './focusService'
import { webSchedules } from './schedulesService'

// A Web shell slot for plugin widgets. Each widget has its own error boundary:
// a throwing widget disappears from the slot, the rest and the app stay up.
import React from 'react'
import { webNotifications } from '@/lib/plugins/notifications'
import { usePluginWidgets } from '@/lib/plugins/usePluginWidgets'
import { useLocalPluginWidgets } from '@/lib/plugins/useLocalPluginWidgets'
import type { PluginWidgetSlot } from '@/lib/plugins/types'
import { webPluginWidgets } from './widgetPlugins'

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

const SLOT_STYLE: Record<Exclude<PluginWidgetSlot, 'top-bar'>, React.CSSProperties> = {
  // Floating over the page at the top right: toasts.
  viewport: {
    position: 'fixed',
    right: 16,
    top: 16,
    zIndex: 70,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 8,
    pointerEvents: 'none',
  },
  // Only when no header is showing: the maximized transcript, beside its restore button.
  'top-center': { position: 'fixed', left: '50%', top: 0, transform: 'translateX(-50%)', zIndex: 49, maxWidth: 'calc(100vw - 16px)', pointerEvents: 'none' },
  'composer-status': { display: 'inline-flex', alignItems: 'center', gap: 6, maxWidth: '100%' },
  corner: {
    position: 'fixed',
    right: 20,
    bottom: 20,
    zIndex: 50,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 8,
    pointerEvents: 'none',
  },
}

export function PluginWidgetHost({ slot }: { slot: Exclude<PluginWidgetSlot, 'top-bar'> }) {
  const cwd = useAppValue((app) => app.cwd)
  const repository = cwd ? { cwd, sessionId: null } : undefined
  const widgets = usePluginWidgets('web', webPluginWidgets, slot)
  // Mods' widgets are content from their server module; the shell draws them.
  const composerWidget = slot === 'composer-status'
  const local = useLocalPluginWidgets(!composerWidget, composerWidget ? undefined : slot)
  const headerStatus = useHeaderSlot('status')
  const composerStatus = useHeaderSlot('composer-status')
  const composerCorner = useHeaderSlot('corner')
  if (widgets.length === 0 && local.length === 0) return null
  // A mod's card is too tall for the header and floats.
  const dock = composerWidget
    ? (composerStatus ?? headerStatus)
    : slot === 'corner'
      ? composerCorner
      : slot === 'top-center' && local.length === 0
        ? headerStatus
        : null
  if (composerWidget && !dock) return null
  const cards = local.map((entry) => (
    <div
      key={`local:${entry.pluginId}:${entry.id}`}
      data-plugin-widget={`${entry.pluginId}:${entry.id}`}
      style={{
        pointerEvents: 'auto',
        minWidth: 200,
        maxWidth: 360,
        background: 'var(--surface)',
        border: `1px solid ${LOCAL_TONE[entry.tone]}`,
        borderRadius: 8,
        padding: '8px 10px',
        fontSize: 12,
        boxShadow: '0 6px 20px rgba(0,0,0,0.25)',
      }}
    >
      <div style={{ fontWeight: 600, color: LOCAL_TONE[entry.tone], marginBottom: 4 }}>{entry.title}</div>
      {entry.lines.map((line, index) => (
        <div key={index} style={{ color: 'var(--text-2)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {line || '\u00a0'}
        </div>
      ))}
    </div>
  ))
  const dockedCorner = slot === 'corner' && dock !== null
  const content = (
    <div
      data-plugin-widget-slot={slot}
      className={dockedCorner ? 'brumby-corner-widgets' : undefined}
      style={dockedCorner ? undefined : dock && !composerWidget ? { display: 'flex', alignItems: 'center', gap: 6 } : SLOT_STYLE[slot]}
    >
      {widgets.map(({ pluginId, id, view }) => {
        const Widget = steady(view)
        return (
          <div
            key={`${pluginId}:${id}`}
            data-plugin-widget={`${pluginId}:${id}`}
            style={{ pointerEvents: 'auto', ...(composerWidget ? { minWidth: 0, maxWidth: '100%' } : {}) }}
          >
            <WidgetBoundary id={`${pluginId}:${id}`}>
              <Widget
                slot={slot}
                services={{
                  notifications: webNotifications.service,
                  'plan-review': webPlanReview,
                  proof: webProof,
                  schedules: webSchedules,
                  'focus-mode': webFocus,
                  repository,
                }}
              />
            </WidgetBoundary>
          </div>
        )
      })}
      {/* A mod's card can be tall: it floats above the composer rather than squeezing the transcript. */}
      {dockedCorner && cards.length > 0 ? <div className="brumby-corner-cards">{cards}</div> : cards}
    </div>
  )
  return dock ? createPortal(content, dock) : content
}

const LOCAL_TONE = { info: 'var(--border-2)', success: 'var(--green, #3fb950)', warning: 'var(--amber, #d29922)', error: 'var(--red, #f85149)' } as const
