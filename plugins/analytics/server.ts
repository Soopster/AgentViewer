// The agent tools for the reports: the same blocks the views draw, as Markdown.
import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBehaviorModule } from '../../lib/plugins/behavior'
import { archiveToolData, archiveToolRefresh, archiveToolReport, archiveToolSessionAnalytics, archiveToolSessions } from '../../lib/archive/tool'

export const behavior: PluginBehaviorModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'analytics',
  tools: {
    usage_report: (args) => archiveToolReport('usage', args),
    dashboard_report: (args) => archiveToolReport('dashboard', args),
    activity_report: (args) => archiveToolReport('activity', args),
    quality_report: (args) => archiveToolReport('quality', args),
    session_health: (args) => archiveToolReport('session', args),
    recent_edits: (args) => archiveToolReport('edits', args),
    secret_findings: (args) => archiveToolReport('secrets', args),
    sessions: archiveToolSessions,
    session_analytics: archiveToolSessionAnalytics,
    data: archiveToolData,
    refresh: archiveToolRefresh,
  },
}
