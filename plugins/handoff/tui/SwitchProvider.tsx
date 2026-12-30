/** @jsxImportSource @opentui/react */
import { useEffect, useState } from 'react'
import { fitText, popoverRootProps, type TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'
import { useSwitch } from '../useSwitch'

export function SwitchProvider({ services, close, focused, width, height, theme, registerKeys }: TuiPluginViewProps) {
  const state = useSwitch(services.session?.session, services.handoff!, services['session-navigation']!, close)
  const { preview, index, busy, select } = state
  const [review, setReview] = useState(false)
  const choices = preview?.providers ?? []
  useEffect(() => {
    registerKeys((key) => {
      if (!focused || key.ctrl || key.meta || key.option) return false
      if (key.name === 'escape') {
        close()
        return true
      }
      if (busy) return true
      if (key.name === 'p') {
        setReview(!review)
        return true
      }
      if (key.name === 'return') {
        void state.proceed()
        return true
      }
      if (!choices.length || review) return false
      if (key.name === 'up' || key.name === 'k') select((index + choices.length - 1) % choices.length)
      else if (key.name === 'down' || key.name === 'j') select((index + 1) % choices.length)
      else return false
      return true
    })
    return () => registerKeys(null)
  })
  const w = Math.max(1, Math.min(width - 2, 88)),
    h = Math.max(1, Math.min(height - 2, 24))
  const count = Math.max(1, h - 11),
    start = Math.max(0, index - count + 1)
  return (
    <box
      {...popoverRootProps(false, { top: Math.floor((height - h) / 2), left: Math.floor((width - w) / 2), width: w, height: h }, 50)}
      border
      title=" Switch provider "
      borderColor={theme.border2}
      backgroundColor={theme.surface}
      paddingX={1}
      flexDirection="column"
    >
      {preview ? (
        <>
          <text fg={theme.text} wrapMode="none">
            {fitText(preview.title, w - 4)}
          </text>
          <text fg={theme.dim} wrapMode="none">
            {fitText(preview.cwd, w - 4)}
          </text>
          <text fg={theme.cyan} wrapMode="none">
            {fitText(preview.chain.join(' → '), w - 4)}
          </text>
          {review ? (
            <scrollbox flexGrow={1} focused={focused}>
              <text fg={theme.text}>{preview.context}</text>
            </scrollbox>
          ) : (
            <box flexGrow={1} flexDirection="column">
              {choices.slice(start, start + count).map((p, i) => (
                <text key={p.id} fg={index === start + i ? theme.cyan : theme.text} wrapMode="none" onMouseDown={() => select(start + i)}>
                  {fitText((index === start + i ? '› ' : '  ') + p.label + ' · ' + p.id, w - 4)}
                </text>
              ))}
              <text fg={theme.muted} wrapMode="word">
                {state.description}
              </text>
            </box>
          )}
          <text fg={theme.cyan} onMouseUp={() => void state.proceed()}>
            {'Enter · ' + state.action}
          </text>
        </>
      ) : !state.error ? (
        <text fg={theme.muted}>Reading conversation…</text>
      ) : null}
      {state.error ? <text fg={theme.red}>{state.error}</text> : null}
      <text fg={theme.dim} onMouseUp={() => setReview(!review)}>
        {'↑ ↓ choose · p ' + (review ? 'accounts' : 'review context') + ' · Esc cancel'}
      </text>
    </box>
  )
}
