/** @jsxImportSource @opentui/react */
// TUI entry for the Analytics plugin: loaded on first open, never at boot.
// One view with a section bar: this session's analytics, and the archive reports.
import { useRef } from 'react'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import type { TuiPluginView, TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'
import { ArchiveReportView } from '../../../tui/opentui/shell/sdkArchive'
import { analyticsSections, type AnalyticsSection } from '../sections'
import { disposeAnalyticsWorker } from './analyticsWorkerClient'
import { AnalyticsPopover, type PaneId } from './AnalyticsView'

function AnalyticsSurface(props: TuiPluginViewProps & { session: boolean }) {
  const { session, services, theme, width, height, placement, useState, registerKeys, close, detach } = props
  const sections = analyticsSections(session)
  const [chosen, setSection] = useState<AnalyticsSection>('section', sections[0].id)
  const section = sections.some((entry) => entry.id === chosen) ? chosen : sections[0].id
  const [pane, setPane] = useState<PaneId>('pane', 0)
  const sectionRef = useRef(section)
  sectionRef.current = section

  // `s` and `S` step through the sections ahead of whatever is showing.
  const register: TuiPluginViewProps['registerKeys'] = (handler) =>
    registerKeys(
      handler &&
        ((key) => {
          if ((key.sequence === 's' || key.sequence === 'S') && !key.ctrl) {
            if (section !== 'current' && handler(key)) return true
            const at = sections.findIndex((entry) => entry.id === sectionRef.current)
            setSection(sections[(at + (key.sequence === 's' ? 1 : -1) + sections.length) % sections.length].id)
            return true
          }
          return handler(key)
        }),
    )

  const header = (
    <box height={1} flexDirection="row" paddingX={1} backgroundColor={theme.surface2}>
      <text fg={theme.dim} wrapMode="none" selectable={false}>
        {'s '}
      </text>
      {sections.map((entry) => (
        <box
          key={entry.id}
          id={`analytics-section:${entry.id}`}
          paddingX={1}
          backgroundColor={entry.id === section ? theme.cyan : theme.surface2}
          onMouseDown={(event: { button: number; stopPropagation?: () => void }) => {
            if (event.button !== 0) return
            event.stopPropagation?.()
            setSection(entry.id)
          }}
        >
          <text fg={entry.id === section ? theme.surface : theme.muted} wrapMode="none" selectable={false}>
            {entry.label}
          </text>
        </box>
      ))}
    </box>
  )

  if (section !== 'current') {
    // Each report keeps its own page, range and choices.
    const scoped: TuiPluginViewProps['useState'] = (name, initial) => useState(`${section}:${name}`, initial)
    return <ArchiveReportView key={section} {...props} useState={scoped} registerKeys={register} report={section} header={header} />
  }
  const transcript = services['session-transcript']
  const docked = placement === 'window'
  if (docked && transcript?.status === 'gone')
    return (
      <box flexDirection="column">
        {header}
        <text fg={theme.dim}>{'  That session is no longer available.'}</text>
      </box>
    )
  if (docked && !transcript?.detail)
    return (
      <box flexDirection="column">
        {header}
        <text fg={theme.dim}>{transcript?.status === 'error' ? '  Could not read the session.' : '  Loading…'}</text>
      </box>
    )
  return (
    <AnalyticsPopover
      header={header}
      docked={docked}
      detail={transcript?.detail ?? null}
      theme={theme}
      width={width}
      height={height}
      onClose={close}
      onKeyHandlerReady={register}
      onDetach={detach}
      pane={pane}
      onPaneChange={setPane}
    />
  )
}

const SessionSurface = (props: TuiPluginViewProps) => <AnalyticsSurface {...props} session />
const ReportsSurface = (props: TuiPluginViewProps) => <AnalyticsSurface {...props} session={false} />

export const module: PluginViewModule<TuiPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'analytics',
  views: { analytics: SessionSurface, 'analytics-reports': ReportsSurface },
  deactivate: disposeAnalyticsWorker,
}
