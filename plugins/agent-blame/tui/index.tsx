/** @jsxImportSource @opentui/react */
// TUI entry for Agent blame in your editor: pick an editor (j/k), read its
// setup, `c` copies the snippet.
import { useEffect, useState } from 'react'
import { AGENT_BLAME_COMMAND, AGENT_BLAME_SETUPS } from '../../../lib/agentBlame/setups'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import {
  fitText,
  KeyHints,
  MODAL_CONTENT_Z_INDEX,
  popoverFrameCells,
  popoverRootProps,
  type TuiPluginView,
  type TuiPluginViewProps,
} from '../../../tui/opentui/shell/sdk'

function AgentBlame({ services, theme, accent, width, height, placement, registerKeys, close }: TuiPluginViewProps) {
  const [cursor, setCursor] = useState(0)
  const setup = AGENT_BLAME_SETUPS[cursor]!
  const copy = () => {
    if (!setup.snippet || !services.clipboard) return
    void services.clipboard.write(setup.snippet)
    services.notices?.show('info', `Copied the ${setup.editor} setup`)
  }
  useEffect(() => {
    registerKeys((key) => {
      if (key.name === 'escape' || key.sequence === 'q') {
        close()
        return true
      }
      if (key.name === 'down' || key.sequence === 'j') {
        setCursor((value) => Math.min(value + 1, AGENT_BLAME_SETUPS.length - 1))
        return true
      }
      if (key.name === 'up' || key.sequence === 'k') {
        setCursor((value) => Math.max(value - 1, 0))
        return true
      }
      if (key.sequence === 'c') {
        copy()
        return true
      }
      return placement === 'overlay'
    })
    return () => registerKeys(null)
  })
  const docked = placement !== 'overlay'
  const frame = popoverFrameCells(docked)
  const popW = docked ? width : Math.min(width - 4, 110)
  const popH = docked ? height : Math.min(height - 2, 34)
  const innerW = popW - frame - 2
  const listW = 30
  const detailW = Math.max(innerW - listW - 2, 20)
  const bodyRows = Math.max(popH - frame - 4, 6)
  const detail = [
    `Where: ${setup.file}`,
    '',
    ...(setup.snippet ? setup.snippet.split('\n') : []),
    ...(setup.snippet ? [''] : []),
    ...setup.notes.map((note) => `· ${note}`),
  ]
  return (
    <box
      id="agent-blame"
      {...popoverRootProps(
        docked,
        { top: Math.max(Math.floor((height - popH) / 2), 0), left: Math.max(Math.floor((width - popW) / 2), 0), width: popW, height: popH },
        MODAL_CONTENT_Z_INDEX,
      )}
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border2 })}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={docked ? undefined : ' Agent blame in your editor '}
      titleColor={accent}
    >
      <box paddingX={1} backgroundColor={theme.surface2}>
        <text fg={accent} wrapMode="none">
          {fitText(`Hovers and lenses from \`${AGENT_BLAME_COMMAND}\` · needs Brumby running (brumby --daemon)`, innerW)}
        </text>
      </box>
      <box flexDirection="row" height={bodyRows} paddingX={1}>
        <box flexDirection="column" width={listW}>
          {AGENT_BLAME_SETUPS.map((entry, index) => (
            <box
              key={entry.id}
              id={`agent-blame-editor:${index}`}
              backgroundColor={index === cursor ? theme.surface3 : theme.surface}
              onMouseDown={() => setCursor(index)}
            >
              <text fg={index === cursor ? theme.text : theme.muted} wrapMode="none" selectable={false}>
                {fitText(`${index === cursor ? '▎' : ' '}${entry.editor}`, listW)}
              </text>
            </box>
          ))}
        </box>
        <box flexDirection="column" width={detailW} marginLeft={2}>
          {detail.slice(0, bodyRows).map((line, index) => (
            <text key={index} fg={index === 0 ? theme.muted : line.startsWith('·') ? theme.muted : theme.text} wrapMode="none">
              {fitText(line || ' ', detailW)}
            </text>
          ))}
        </box>
      </box>
      <box paddingX={1} backgroundColor={theme.surface2}>
        <KeyHints
          hint={`j/k editor${setup.snippet && services.clipboard ? ' · c copy the setup' : ''} · esc close`}
          theme={theme}
          fg={theme.dim}
          width={innerW}
        />
      </box>
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'agent-blame',
  views: { 'agent-blame': AgentBlame },
}
