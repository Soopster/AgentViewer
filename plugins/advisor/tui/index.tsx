/** @jsxImportSource @opentui/react */
import { SpanText } from '../../../tui/opentui/shell/sdk'
import { useEffect } from 'react'
import { KeyHints, PopoverDetachButton, fitText, popoverRootProps, type TuiPluginView, type TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import { advisorAge } from '../../../lib/plugins/advisor'
import { statsLine, useAdvisorView } from '../useAdvisorView'

function Advisor(props: TuiPluginViewProps) {
  const { services, theme, width, height, placement, close, detach, focused, registerKeys } = props
  const repository = services.repository!
  const current = services.session?.session
  const session = repository.sessionId && current?.sessionId === repository.sessionId ? { provider: current.provider, sessionId: repository.sessionId } : null
  const state = useAdvisorView({
    service: services.advisor!,
    cwd: repository.cwd,
    session,
    insert: services.composer?.insertText ? (text) => services.composer!.insertText!(text) : undefined,
  })
  useEffect(() => {
    registerKeys((key) => {
      if (!focused || key.ctrl || key.meta || key.option) return false
      if (key.shift && /^[a-z]$/.test(key.name)) return false
      switch (key.name) {
        case 'escape':
          close()
          return true
        case 'down':
        case 'j':
          state.moveRow(1)
          return true
        case 'up':
        case 'k':
          state.moveRow(-1)
          return true
        case 'right':
        case 'l':
        case 'space':
        case 'return':
          void state.change(state.row, 1)
          return true
        case 'left':
        case 'h':
          void state.change(state.row, -1)
          return true
        case 'a':
          void state.ask()
          return true
        case 'c':
          state.toComposer()
          return true
        case 'y':
          void state.resolve(true)
          return true
        case 'n':
          void state.resolve(false)
          return true
        case 'g':
          void state.refresh()
          return true
      }
      return false
    })
    return () => registerKeys(null)
  })
  const overlay = placement === 'overlay'
  const w = overlay ? Math.max(1, Math.min(width - 4, 110)) : width
  const h = overlay ? Math.max(1, height - 4) : height
  const inner = Math.max(1, w - (overlay ? 4 : 2))
  const labelWidth = 26
  const answerLines = state.answer ? state.answer.text.split('\n') : []
  const history = state.snapshot?.history ?? []
  const proposal = state.snapshot?.proposals[0]
  const hints = [
    ...(proposal ? ['y accept suggestion', 'n dismiss'] : []),
    'j/k move',
    '←/→ change',
    state.armed ? 'a again to confirm' : 'a ask now',
    ...(state.answer ? ['c to composer'] : []),
    'g refresh',
    'Esc close',
  ]
  return (
    <box
      {...popoverRootProps(!overlay, { top: 2, left: Math.max(0, Math.floor((width - w) / 2)), width: w, height: h }, 50)}
      {...(overlay ? { border: true, borderColor: theme.border2, title: ' Advisor ' } : {})}
      backgroundColor={theme.surface}
      flexDirection="column"
      paddingX={1}
    >
      {overlay && detach ? <PopoverDetachButton theme={theme} onPress={detach} /> : null}
      <text fg={theme.text} wrapMode="none">
        {fitText(
          `Advisor · ${repository.cwd.split('/').filter(Boolean).slice(-2).join('/')}${state.snapshot?.remaining === undefined ? '' : state.snapshot.remaining === null ? ' · no call limit' : ` · ${state.snapshot.remaining} call${state.snapshot.remaining === 1 ? '' : 's'} left here`}`,
          Math.max(1, inner - 14),
        )}
      </text>
      {state.error || state.notice ? (
        <text fg={state.error ? theme.red : state.armed ? theme.amber : theme.muted} wrapMode="none">
          {fitText(state.error ?? state.notice, inner)}
        </text>
      ) : null}
      <scrollbox height={Math.max(4, h - (overlay ? 2 : 0) - 4)} width={inner}>
        {!state.snapshot && !state.error ? <text fg={theme.muted}>Loading…</text> : null}
        {proposal ? (
          <text
            fg={theme.amber}
            wrapMode="word"
          >{`Agent suggests ${proposal.setting} = ${proposal.value}: “${proposal.reason}” (y accepts, n dismisses${state.snapshot!.proposals.length > 1 ? `, ${state.snapshot!.proposals.length - 1} more` : ''})`}</text>
        ) : null}
        {state.rows.map((row, index) => {
          const selected = index === state.row
          return (
            <SpanText
              key={row.id}
              wrapMode="none"
              onMouseDown={() => {
                state.selectRow(index)
                void state.change(index, 1)
              }}
            >
              <span fg={selected && focused ? theme.cyan : theme.dim}>{selected ? '› ' : '  '}</span>
              <span fg={theme.text}>{fitText(row.label, labelWidth)}</span>
              <span fg={row.value === 'off' ? theme.dim : theme.cyan}>{fitText(` ${row.value}`, 22)}</span>
              <span fg={theme.dim}>{fitText(selected ? ` ${row.hint}` : '', Math.max(0, inner - labelWidth - 24))}</span>
            </SpanText>
          )
        })}
        {state.snapshot ? (
          <>
            <text fg={theme.muted} wrapMode="none">
              {' '}
            </text>
            <text fg={theme.cyan} wrapMode="none">
              HISTORY
            </text>
            <text fg={theme.muted} wrapMode="word">
              {statsLine(state.snapshot)}
            </text>
            {history.slice(0, 8).map((item) => (
              <text key={item.adviceId} wrapMode="none" fg={theme.text}>
                {fitText(
                  `${advisorAge(item.at).padStart(4)}  ${item.trigger}${item.followUp ? ' follow-up' : ''} · ${item.advisor}${item.asking ? ` ← ${item.asking}` : ''} · ${item.sound ? 'sound' : 'advice'}${item.outcome ? ` · ${item.outcome.adopted ? 'adopted' : 'rejected'}${item.outcome.validationPassed === undefined ? '' : item.outcome.validationPassed ? ', passed' : ', failed'}` : ''}`,
                  inner,
                )}
              </text>
            ))}
          </>
        ) : null}
        {state.asking ? (
          <text fg={theme.cyan} wrapMode="none">
            Asking the advisor…
          </text>
        ) : null}
        {answerLines.length ? (
          <>
            <text fg={theme.muted} wrapMode="none">
              {' '}
            </text>
            <text fg={state.answer?.skipped ? theme.amber : theme.cyan} wrapMode="none">
              {state.answer?.skipped ? 'SKIPPED' : 'ADVICE'}
            </text>
            <text fg={theme.text} wrapMode="word">
              {state.answer!.text}
            </text>
          </>
        ) : null}
      </scrollbox>
      <KeyHints hint={hints.join(' · ')} theme={theme} width={inner} />
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'advisor', views: { advisor: Advisor } }
