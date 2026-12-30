/** @jsxImportSource @opentui/react */
// Corner widget: the next schedule to fire. Drawn only while one is enabled.
import { useBackgroundRead } from '../../../lib/plugins/backgroundRead'
import { PLUGIN_API_VERSION, type PluginWidgetModule } from '../../../lib/plugins/types'
import { nextRunLine, nextScheduledRun } from '../../../lib/schedules/describe'
import { fitText, type TuiPluginWidget, type TuiPluginWidgetProps } from '../../../tui/opentui/shell/sdk'

const POLL_MS = 30_000

function NextRunWidget({ services, theme, width }: TuiPluginWidgetProps) {
  const service = services?.schedules
  // The drawn line is the answer, so a read that changes nothing renders nothing.
  const { value: line } = useBackgroundRead(
    async (signal) => {
      const next = nextScheduledRun(await service!.list(signal))
      return next ? nextRunLine(next, Date.now()) : ''
    },
    { plugin: 'schedules', place: 'every repository', every: () => POLL_MS, enabled: Boolean(service) },
  )
  if (!line) return null
  return (
    <box width={width} height={3} border borderStyle="single" borderColor={theme.dim} backgroundColor={theme.surface} paddingX={1}>
      <text fg={theme.text} wrapMode="none" selectable={false}>
        {fitText(`⏱ ${line}`, width - 4)}
      </text>
    </box>
  )
}

export const widgets: PluginWidgetModule<TuiPluginWidget> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'schedules', widgets: { 'next-run': NextRunWidget } }
