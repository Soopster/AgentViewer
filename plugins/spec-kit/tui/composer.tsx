/** @jsxImportSource @opentui/react */
import { useEffect, type ComponentType } from 'react'
import { PLUGIN_API_VERSION } from '../../../lib/plugins/types'
import type { PluginComposerModule } from '../../../lib/plugins/composer'
import { fitText, type TuiComposerAccessoryProps } from '../../../tui/opentui/shell/sdk'
import { tuiSpecKit } from '../../../tui/opentui/shell/sdkSpecKit'
import { useSpecKitStrip } from '../strip'

const Chip = ({ label, color, hover, press }: { label: string; color: string; hover: string; press: () => void }) => (
  <text
    fg={color}
    bg={hover}
    wrapMode="none"
    selectable={false}
    flexShrink={0}
    onMouseDown={(event: { button: number; stopPropagation: () => void }) => {
      if (event.button !== 0) return
      event.stopPropagation()
      press()
    }}
  >{` ${label} `}</text>
)

function SpecKitStrip(props: TuiComposerAccessoryProps) {
  const strip = useSpecKitStrip(tuiSpecKit, props)
  const rows = !strip ? 0 : strip.stages.length ? 2 : 1
  useEffect(() => props.report({ rows }), [props.report, rows])
  if (!strip) return null
  const { theme, width } = props
  const actions = strip.actions.reduce((total, action) => total + action.label.length + 3, 0)
  return (
    <box flexDirection="column" marginLeft={props.marginLeft} width={width} height={rows} flexShrink={0}>
      {strip.stages.length ? (
        <box flexDirection="row" height={1} overflow="hidden" gap={1}>
          {strip.stages.map((item) => (
            <Chip key={item.stage} label={`/${item.stage}`} color={theme.cyan} hover={theme.surface2} press={item.run} />
          ))}
        </box>
      ) : null}
      <box flexDirection="row" height={1} overflow="hidden" gap={1}>
        <text fg={strip.warn ? theme.amber : theme.muted} wrapMode="none" flexShrink={1}>
          {fitText(strip.text, Math.max(width - actions, 12))}
        </text>
        {strip.actions.map((action) => (
          <Chip key={action.id} label={action.label} color={theme.cyan} hover={theme.surface2} press={action.run} />
        ))}
      </box>
    </box>
  )
}

export const composer: PluginComposerModule<ComponentType<TuiComposerAccessoryProps>> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'spec-kit',
  accessories: { 'spec-kit-strip': SpecKitStrip },
}
