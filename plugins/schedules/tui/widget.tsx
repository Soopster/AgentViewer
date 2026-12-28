/** @jsxImportSource @opentui/react */
// Corner widget: the next schedule to fire. Drawn only while one is enabled.
import { useEffect, useState } from 'react'
import { PLUGIN_API_VERSION, type PluginWidgetModule } from '../../../lib/plugins/types'
import { nextRunLine, nextScheduledRun } from '../../../lib/schedules/describe'
import { fitText, type TuiPluginWidget, type TuiPluginWidgetProps } from '../../../tui/opentui/shell/sdk'

const POLL_MS = 30_000

function NextRunWidget({ services, theme, width }: TuiPluginWidgetProps) {
  const service = services?.schedules
  // The drawn line is the state, so a poll that changes nothing renders nothing.
  const [line, setLine] = useState<string | null>(null)
  useEffect(() => {
    if (!service) return
    const controller = new AbortController()
    const load = () => service.list(controller.signal)
      .then(all => {
        if (controller.signal.aborted) return
        const next = nextScheduledRun(all)
        setLine(next ? nextRunLine(next, Date.now()) : null)
      })
      .catch(() => {})
    void load()
    const timer = setInterval(load, POLL_MS)
    return () => { controller.abort(); clearInterval(timer) }
  }, [service])
  if (!line) return null
  return (
    <box width={width} height={3} border borderStyle="single" borderColor={theme.dim} backgroundColor={theme.surface} paddingX={1}>
      <text fg={theme.text} wrapMode="none" selectable={false}>{fitText(`⏱ ${line}`, width - 4)}</text>
    </box>
  )
}

export const widgets: PluginWidgetModule<TuiPluginWidget> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'schedules', widgets: { 'next-run': NextRunWidget } }
