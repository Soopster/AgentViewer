/** @jsxImportSource @opentui/react */
import { useEffect, useRef, useState } from 'react'
import type { ScrollBoxRenderable, TextareaRenderable } from '@opentui/core'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import type { AgentProvider } from '../../../lib/types'
import { evidenceSessions, HEALTH_LABEL, type CorrectionRule, type RuleHealth } from '../../../lib/corrections/types'
import { KeyHints, popoverRootProps, PopoverDetachButton, fitText, type TuiPluginView, type TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'
import { HEALTH_HINT, useCorrectionsView } from '../useCorrectionsView'

const GLYPH: Record<RuleHealth, string> = { proposed: '○', active: '●', holding: '✓', 'not-working': '▲', muted: '·', promoted: '↑' }

function Corrections(props: TuiPluginViewProps) {
  const { services, theme, width, height, focused, placement, detach, registerKeys, setCapture, useState: scoped } = props
  const state = useCorrectionsView(services.corrections!, services.repository!.cwd, scoped)
  const [editing, setEditing] = useState(false),
    [evidenceIndex, setEvidenceIndex] = scoped('evidence', 0)
  const editor = useRef<TextareaRenderable>(null),
    list = useRef<ScrollBoxRenderable>(null)
  const overlay = placement === 'overlay',
    w = overlay ? Math.max(1, Math.min(width - 4, 140)) : width,
    h = overlay ? Math.max(1, height - 4) : height
  const inner = Math.max(1, w - 2),
    narrow = inner < 80,
    listWidth = narrow ? inner : Math.min(46, Math.floor(inner * 0.4)),
    detailWidth = narrow ? inner : inner - listWidth - 1
  const rule = state.rule,
    color = (health: RuleHealth) =>
      health === 'not-working' ? theme.amber : health === 'active' || health === 'holding' ? theme.green : health === 'proposed' ? theme.cyan : theme.dim
  const evidence = rule ? [...rule.evidence].reverse() : []
  const openEvidence = () => {
    const item = evidence[Math.min(evidenceIndex, evidence.length - 1)]
    if (item)
      services['session-navigation']?.open(
        {
          provider: item.provider as AgentProvider,
          sessionId: item.sessionId,
          ...(item.providerInstanceId ? { providerInstanceId: item.providerInstanceId } : {}),
        },
        item.uuid,
      )
  }
  useEffect(() => {
    setCapture(focused && editing ? 'input' : false)
    return () => setCapture(false)
  }, [focused, editing, setCapture])
  useEffect(() => {
    setEvidenceIndex(0)
  }, [rule?.id, setEvidenceIndex])
  useEffect(() => {
    registerKeys((key) => {
      if (!focused) return false
      if (editing) {
        if (key.name === 'escape') {
          setEditing(false)
          return true
        }
        if ((key.ctrl && key.name === 's') || (key.name === 'return' && !key.shift)) {
          void state.edit(editor.current?.plainText ?? '').then((ok) => {
            if (ok) setEditing(false)
          })
          return true
        }
        return false
      }
      if (key.ctrl || key.meta || state.busy) return false
      const move = (delta: number) => {
        const at = state.rules.findIndex((item) => item.id === rule?.id),
          next = state.rules[Math.max(0, Math.min(state.rules.length - 1, at + delta))]
        if (next) state.select(next.id)
      }
      const keep = key.name === 'x' || key.name === 'p' || key.name === 'l'
      if (!keep) state.disarm()
      const actions: Record<string, () => void> = {
        escape: () => props.close(),
        j: () => move(1),
        down: () => move(1),
        k: () => move(-1),
        up: () => move(-1),
        a: () => {
          if (rule?.status === 'proposed') void state.accept()
        },
        m: () => {
          if (rule && rule.status !== 'promoted') void state.mute()
        },
        e: () => {
          if (rule) setEditing(true)
        },
        g: () => {
          if (rule) void state.toggleScope()
        },
        x: () => {
          void state.remove()
        },
        p: () => {
          if (rule && rule.status !== 'promoted') void state.promote()
        },
        l: () => {
          void state.mine()
        },
        r: () => {
          void state.refresh()
        },
        ']': () => setEvidenceIndex((index) => Math.min(evidence.length - 1, index + 1)),
        '[': () => setEvidenceIndex((index) => Math.max(0, index - 1)),
        o: openEvidence,
        return: openEvidence,
      }
      const action = actions[key.sequence === '[' || key.sequence === ']' ? key.sequence : key.name]
      if (!action) return false
      action()
      return true
    })
    return () => registerKeys(null)
  })
  const snapshot = state.snapshot
  const header = snapshot
    ? `${snapshot.rules.filter((item) => item.status === 'active').length} active · ${snapshot.rules.filter((item) => item.status === 'proposed').length} proposed · ${snapshot.pending} waiting${snapshot.lastMinedAt ? ` · learned ${new Date(snapshot.lastMinedAt).toISOString().slice(0, 10)}` : ''}`
    : 'Loading…'
  const detail = (item: CorrectionRule) => {
    const health = state.health(item)
    return (
      <scrollbox flexGrow={1} minHeight={1} paddingX={1}>
        <text fg={theme.text} wrapMode="word">
          {item.text}
        </text>
        <text
          fg={color(health)}
          wrapMode="word"
        >{`${GLYPH[health]} ${HEALTH_LABEL[health]} · ${item.scope === 'global' ? 'every repository' : 'this repository'} · ${item.author === 'person' ? 'edited by you' : 'learned'}`}</text>
        <text fg={theme.muted} wrapMode="word">
          {HEALTH_HINT[health]}
        </text>
        <text fg={theme.dim}> </text>
        <text
          fg={theme.text}
          wrapMode="word"
        >{`Corrected ${item.evidence.length}× across ${evidenceSessions(item)} sessions · shown ${item.injections}× · corrected again after being shown ${item.recurrences.injected}× · without being shown ${item.recurrences.notInjected}×`}</text>
        {item.appliesWhen.keywords.length || item.appliesWhen.paths.length ? (
          <text fg={theme.muted} wrapMode="word">{`Applies to: ${[...item.appliesWhen.paths, ...item.appliesWhen.keywords].join(', ')}`}</text>
        ) : null}
        {item.promotedTo ? <text fg={theme.muted} wrapMode="word">{`Written into ${item.promotedTo}`}</text> : null}
        <text fg={theme.dim}> </text>
        <text fg={theme.cyan}>{`Evidence ([ ] move · ⏎ open)`}</text>
        {evidence.map((ev, index) => (
          <box
            key={ev.candidateId}
            flexDirection="column"
            flexShrink={0}
            backgroundColor={index === evidenceIndex ? theme.surface3 : undefined}
            onMouseDown={() => {
              if (focused) {
                setEvidenceIndex(index)
                if (index === evidenceIndex) openEvidence()
              }
            }}
          >
            <text fg={ev.recurrence === 'injected' ? theme.amber : theme.muted} wrapMode="none">
              {fitText(
                `${index === evidenceIndex ? '›' : ' '} ${new Date(ev.ts).toISOString().slice(0, 10)} · ${ev.provider}${ev.recurrence ? ` · again, ${ev.recurrence === 'injected' ? 'after being shown' : 'not shown'}` : ''}`,
                detailWidth - 3,
              )}
            </text>
            <text fg={theme.text} wrapMode="word">{`  “${ev.excerpt}”`}</text>
          </box>
        ))}
        <text fg={theme.dim} wrapMode="word">
          Rules are guidance agents read, not something enforced.
        </text>
      </scrollbox>
    )
  }
  return (
    <box
      {...popoverRootProps(!overlay, { top: 2, left: Math.max(0, Math.floor((width - w) / 2)), width: w, height: h }, props.zIndex ?? 50)}
      border={overlay}
      borderColor={theme.border2}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={overlay ? ' Correction Memory ' : undefined}
    >
      {overlay && detach ? <PopoverDetachButton theme={theme} onPress={detach} /> : null}
      <box height={1} flexShrink={0} paddingX={1}>
        <text fg={theme.cyan} wrapMode="none">
          {fitText(header, inner - 2)}
        </text>
      </box>
      {state.notice || snapshot?.lastMineError ? (
        <box flexShrink={0} paddingX={1}>
          <text fg={theme.amber} wrapMode="word">
            {state.notice || `Last learning run failed: ${snapshot?.lastMineError}`}
          </text>
        </box>
      ) : null}
      <box flexGrow={1} minHeight={0} flexDirection="row" overflow="hidden">
        {!narrow || !editing ? (
          <box width={listWidth} flexShrink={0} flexDirection="column" border={!narrow ? ['right'] : false} borderColor={theme.border}>
            <scrollbox ref={list} flexGrow={1} minHeight={1}>
              {state.rules.map((item) => {
                const health = state.health(item),
                  on = item.id === rule?.id
                return (
                  <box
                    key={item.id}
                    height={1}
                    flexShrink={0}
                    paddingX={1}
                    backgroundColor={on ? theme.surface3 : undefined}
                    onMouseDown={() => {
                      if (focused && !state.busy) state.select(item.id)
                    }}
                  >
                    <text fg={on ? theme.cyan : theme.text} wrapMode="none">
                      {fitText(`${GLYPH[health]} ${item.text}`, listWidth - 3)}
                    </text>
                  </box>
                )
              })}
              {snapshot && !state.rules.length ? (
                <box padding={1}>
                  <text fg={theme.dim} wrapMode="word">
                    {snapshot.pending
                      ? `${snapshot.pending} prompts read like pushback. Press l twice to learn rules from them (a model reads only those prompts).`
                      : 'Nothing learned yet. When you push back on an agent ("no, use the existing helper"), it is noted here.'}
                  </text>
                </box>
              ) : null}
            </scrollbox>
          </box>
        ) : null}
        {!narrow || editing ? (
          <box width={detailWidth} flexShrink={0} flexDirection="column" minWidth={0}>
            {rule ? (
              editing ? (
                <box flexGrow={1} flexDirection="column" paddingX={1}>
                  <KeyHints hint="⏎ save · esc cancel" theme={theme} fg={theme.cyan} />
                  <textarea key={`${rule.id}:${rule.version}`} ref={editor} initialValue={rule.text} focused={focused} flexGrow={1} width="100%" />
                </box>
              ) : (
                detail(rule)
              )
            ) : null}
          </box>
        ) : null}
      </box>
      <box height={1} flexShrink={0} paddingX={1}>
        <KeyHints
          hint={state.busy ? 'Working…' : editing ? '' : 'a accept · m mute · e edit · g scope · p promote · x delete · l learn · esc close'}
          theme={theme}
          fg={state.busy ? theme.amber : theme.dim}
          width={inner - 2}
        />
      </box>
    </box>
  )
}
export const module: PluginViewModule<TuiPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'corrections', views: { corrections: Corrections } }
