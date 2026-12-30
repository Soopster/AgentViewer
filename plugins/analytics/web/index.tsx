'use client'

// Web entry for the Analytics plugin: its own chunk, loaded on first open.
// One view with a section bar: this session's analytics, and the archive reports.
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { ArchiveReportView } from '@/components/shell/sdkArchive'
import { analyticsSections, type AnalyticsSection } from '../sections'
import AnalyticsPopover, { type PaneId } from './AnalyticsView'

function AnalyticsSurface(props: WebPluginViewProps & { session: boolean }) {
  const { session, services, close, useState } = props
  const sections = analyticsSections(session)
  const [chosen, setSection] = useState<AnalyticsSection>('section', sections[0].id)
  const section = sections.some((entry) => entry.id === chosen) ? chosen : sections[0].id
  const [pane, setPane] = useState<PaneId>('pane', 0)

  const header = (
    <nav aria-label="Analytics section" style={{ display: 'flex', flexWrap: 'wrap', gap: 2, padding: '8px 14px 0', background: 'var(--surface-2)' }}>
      {sections.map((entry) => (
        <button
          key={entry.id}
          type="button"
          aria-current={entry.id === section ? 'page' : undefined}
          onClick={() => setSection(entry.id)}
          style={{
            fontSize: 12,
            padding: '5px 12px',
            cursor: 'pointer',
            border: 'none',
            borderBottom: `2px solid ${entry.id === section ? 'var(--accent)' : 'transparent'}`,
            background: 'transparent',
            color: entry.id === section ? 'var(--text)' : 'var(--text-2)',
            fontWeight: entry.id === section ? 600 : 400,
          }}
        >
          {entry.label}
        </button>
      ))}
    </nav>
  )

  if (section !== 'current') return <ArchiveReportView key={section} {...props} report={section} header={header} />
  return <AnalyticsPopover open onClose={close} input={services['session-transcript'] ?? null} pane={pane} onPaneChange={setPane} header={header} />
}

const SessionSurface = (props: WebPluginViewProps) => <AnalyticsSurface {...props} session />
const ReportsSurface = (props: WebPluginViewProps) => <AnalyticsSurface {...props} session={false} />

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'analytics',
  views: { analytics: SessionSurface, 'analytics-reports': ReportsSurface },
}
