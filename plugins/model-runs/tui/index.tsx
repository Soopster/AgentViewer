/** @jsxImportSource @opentui/react */
import { useEffect, useRef, useState } from 'react'
import type { TextareaRenderable } from '@opentui/core'
import { popoverRootProps, fitText, type TuiPluginView, type TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import { summary, useRuns } from '../useRuns'

function ModelRuns(props: TuiPluginViewProps) {
  return <Workspace key={props.services.repository!.cwd} {...props} />
}
function Workspace({ services, focused, close, registerKeys, theme, width, height, placement }: TuiPluginViewProps) {
  const cwd = services.repository!.cwd
  const s = useRuns(cwd, services['model-runs']!, services['session-navigation'])
  const { board, run, item, choices } = s
  const [row, setRow] = useState(0)
  const [editing, edit] = useState<'prompt' | 'model' | null>(null)
  const input = useRef<TextareaRenderable>(null)
  const choice = choices[row]
  const overlay = placement === 'overlay'
  const w = overlay ? Math.max(1, Math.min(124, width - 2)) : width
  const h = overlay ? Math.max(1, height - 2) : height
  const fit = (text: string) => fitText(text.replace(/\s+/g, ' '), Math.max(1, w - 4))
  const history = (step: number) => {
    const ids = ['', ...board.runs.map((r) => r.id)]
    s.select(ids[(ids.indexOf(s.id) + step + ids.length) % ids.length])
  }
  const cycle = (step: number) => {
    if (!choice || !board.accounts.length) return
    const ids = board.accounts.map((a) => a.id)
    s.change(row, { account: ids[(ids.indexOf(choice.account) + step + ids.length) % ids.length], model: '' })
  }
  const model = () => {
    if (!choice) return
    const list = s.models[choice.account]
    if (!list) return void s.discover(choice.account)
    s.change(row, { ...choice, model: list[list.indexOf(choice.model) + 1] ?? '' })
  }
  useEffect(() => {
    registerKeys((key) => {
      if (!focused) return false
      const k = key.name
      if (editing) {
        if (k === 'escape' || (k === 'return' && (key.ctrl || editing === 'model'))) {
          edit(null)
          return true
        }
        return false
      }
      if (k === 'escape') {
        if (s.armed) s.arm(false)
        else close()
        return true
      }
      if (key.ctrl || key.meta || key.option || s.busy) return false
      if (k === '[' || k === 'leftbracket' || key.sequence === '[') history(-1)
      else if (k === ']' || k === 'rightbracket' || key.sequence === ']') history(1)
      else if (run && item) {
        if (k === 'n') s.select('')
        else if (k === 'd' && item.finished) void s.inspect()
        else if (k === 's') s.stage()
        else if (k === 'o' && s.open) {
          s.open()
          close()
        } else if (k === 'left' || k === 'right') s.select(run.id, (s.index + (k === 'left' ? -1 : 1) + run.candidates.length) % run.candidates.length)
        else return false
      } else if (choice) {
        if (k === 'up' || k === 'down') setRow((row + (k === 'up' ? -1 : 1) + choices.length) % choices.length)
        else if (k === 'left' || k === 'right') cycle(k === 'left' ? -1 : 1)
        else if (k === 'p') edit('prompt')
        else if (k === 'm') edit('model')
        else if (k === 'l') model()
        else if (k === 'a') s.add()
        else if (k === 'x' && choices.length > 2) {
          s.setChoices(choices.filter((_, i) => i !== row))
          setRow(0)
        } else if (k === 'r' && s.prompt.trim()) void s.start()
        else return false
      } else return false
      return true
    })
    return () => registerKeys(null)
  })
  return (
    <box
      {...popoverRootProps(!overlay, { top: 1, left: Math.floor((width - w) / 2), width: w, height: h }, 50)}
      border={overlay}
      title=" Multi-model runs "
      borderColor={theme.border2}
      backgroundColor={theme.surface}
      paddingX={1}
      flexDirection="column"
    >
      <text flexShrink={0} fg={theme.cyan} onMouseUp={() => history(1)}>
        {fit((run ? run.branch + ' @ ' + run.base.slice(0, 8) : 'New comparison') + ' · [ ] history · ' + cwd)}
      </text>
      {run && item ? (
        <>
          <text flexShrink={0} fg={theme.text}>
            {fit(run.prompt)}
          </text>
          {run.candidates.map((c, i) => (
            <text flexShrink={0} key={i} fg={s.index === i ? theme.cyan : theme.muted} onMouseDown={() => s.select(run.id, i)}>
              {fit(
                (s.index === i ? '› ' : '  ') +
                  (run.staged === i ? 'STAGED · ' : '') +
                  c.account +
                  ' · ' +
                  (c.model || 'default') +
                  ' · ' +
                  summary(c, run.started),
              )}
            </text>
          ))}
          <text flexShrink={0} fg={theme.dim}>
            {fit(item.path ?? 'Preparing worktree')}
          </text>
          <scrollbox key={s.id + s.index + Boolean(s.review)} height={Math.max(2, h - run.candidates.length - 10)} focused={focused}>
            {item.error && (
              <text flexShrink={0} fg={theme.red}>
                {item.error}
              </text>
            )}
            <text flexShrink={0} fg={theme.text}>
              {s.review ? s.review.diff || 'No changes' : item.answer || 'Open the session for live activity.'}
            </text>
          </scrollbox>
          {s.armed && (
            <text flexShrink={0} fg={theme.amber}>
              {fit('Press s again to stage on ' + run.branch + ' · Esc cancel')}
            </text>
          )}
          <box flexDirection="row" height={1} flexShrink={0}>
            <text flexShrink={0} fg={theme.cyan} onMouseUp={() => s.select('')}>
              {'n new  '}
            </text>
            {s.open && (
              <text
                flexShrink={0}
                fg={theme.cyan}
                onMouseUp={() => {
                  s.open?.()
                  close()
                }}
              >
                {'o open  '}
              </text>
            )}
            {item.finished && (
              <text flexShrink={0} fg={theme.cyan} onMouseUp={() => void s.inspect()}>
                {'d diff  '}
              </text>
            )}
            {s.canStage && (
              <text flexShrink={0} fg={theme.cyan} onMouseUp={s.stage}>
                {'s stage  '}
              </text>
            )}
            <text flexShrink={0} fg={theme.dim}>
              ← → choose · Esc close
            </text>
          </box>
        </>
      ) : (
        <>
          {choices.map((c, i) => (
            <text
              flexShrink={0}
              key={i}
              fg={i === row ? theme.cyan : theme.text}
              onMouseDown={() => {
                if (!editing) setRow(i)
              }}
            >
              {fit((i === row ? '› ' : '  ') + c.account + ' · ' + (c.model || 'account default'))}
            </text>
          ))}
          {editing === 'model' && choice ? (
            <input focused={focused} value={choice.model} onInput={(v) => s.change(row, { ...choice, model: v })} placeholder="Model ID or empty for default" />
          ) : null}
          <text flexShrink={0} fg={theme.muted} onMouseUp={() => edit('prompt')}>
            Shared prompt
          </text>
          {editing === 'prompt' ? (
            <textarea
              ref={input}
              focused={focused}
              height={Math.max(2, h - choices.length - 9)}
              initialValue={s.prompt}
              onContentChange={() => s.setPrompt(input.current?.plainText ?? '')}
            />
          ) : (
            <scrollbox height={Math.max(2, h - choices.length - 11)}>
              <text flexShrink={0} fg={theme.text}>
                {s.prompt || 'Press p to write the task.'}
              </text>
            </scrollbox>
          )}
          {editing ? (
            <text flexShrink={0} fg={theme.cyan}>
              Esc finish editing
            </text>
          ) : (
            <>
              <text flexShrink={0} fg={theme.amber}>
                {fit('Each turn uses quota in a new worktree from HEAD. Local edits excluded.')}
              </text>
              <text flexShrink={0} fg={theme.dim}>
                {fit('↑ ↓ row · ← → account · m model ID · l ' + (choice && s.models[choice.account] ? 'next model' : 'load models') + ' · a add · x remove')}
              </text>
              <text
                flexShrink={0}
                fg={theme.cyan}
                onMouseUp={() => {
                  if (s.prompt.trim()) void s.start()
                }}
              >
                {fit('p prompt · r run ' + choices.length + ' models · Esc close')}
              </text>
            </>
          )}
        </>
      )}
      {s.busy && (
        <text flexShrink={0} fg={theme.muted}>
          Working…
        </text>
      )}
      {s.error && (
        <text flexShrink={0} fg={theme.red}>
          {fit(s.error)}
        </text>
      )}
    </box>
  )
}
export const module: PluginViewModule<TuiPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'model-runs', views: { 'model-runs': ModelRuns } }
