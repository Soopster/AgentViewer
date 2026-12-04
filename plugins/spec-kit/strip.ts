'use client'
// The composer strip's reading and choices, shared by both renderers.
import { useEffect, useState } from 'react'
import type { PluginSpecKitService } from '../../lib/plugins/specKit'
import type { ComposerAccessoryProps } from '../../lib/plugins/composer'
import { specKitSessionKey, STAGE_INFO, type SpecKitState, type SpecStage } from '../../lib/specKit/types'
import { isSpecKitMessage } from '../../lib/specKit/command'
import { command, draftSuggestions, pipelineAction, pipelineLine, progressBar } from './model'

export interface StripAction { id: string; label: string; run: () => void }
export interface Strip { text: string; warn: boolean; actions: StripAction[]; stages: { stage: SpecStage; label: string; run: () => void }[] }
const POLL_MS = 5_000

export function useSpecKitStrip(service: PluginSpecKitService, props: ComposerAccessoryProps): Strip | null {
  const [state, setState] = useState<SpecKitState | null>(null)
  const [tick, setTick] = useState(0)
  const { cwd, visible, signal, draft } = props
  const session = specKitSessionKey(props.session)
  const typing = isSpecKitMessage(draft)
  useEffect(() => {
    if (!cwd || !visible || signal.aborted) return
    let live = true
    const read = () => service.read(cwd, session, signal)
      // An unchanged reading keeps its identity, so an idle composer never re-renders.
      .then(next => { if (live) setState(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next) })
      .catch(() => {})
    void read()
    const timer = setInterval(() => { void read() }, POLL_MS)
    return () => { live = false; clearInterval(timer) }
  }, [service, cwd, session, visible, signal, tick, typing])

  if (!cwd || !visible || !state || (!state.initialized && !typing)) return null
  const composer = props.services.composer
  const text = draft.trim()
  /** The command, keeping whatever was already typed as its arguments. */
  const compose = (line: string) => typing || !text ? line : `${line.trimEnd()} ${text}`
  const fill = (line: string) => composer?.stageDraft?.(compose(line), draft)
  const send = (line: string) => { void Promise.resolve(composer?.sendDraft(compose(line).trim())).then(() => setTick(value => value + 1)).catch(() => {}) }
  const open: StripAction = { id: 'open', label: 'Open', run: () => props.services.commands?.run('spec-kit-open') }
  const stages = draftSuggestions(draft).map(stage => ({ stage, label: STAGE_INFO[stage].label, run: () => { composer?.stageDraft?.(command(stage), draft) } }))
  const active = state.active
  const pipeline = state.pipeline && state.pipeline.status !== 'done' ? state.pipeline : null
  if (pipeline) {
    const action = pipelineAction(pipeline)
    const actions: StripAction[] = []
    if (action) actions.push({ id: 'approve', label: action.label, run: () => { void composer?.sendDraft(action.command) } })
    if (pipeline.status === 'gate') actions.push({ id: 'revise', label: 'Revise', run: () => fill('/speckit /revise ') })
    actions.push({ id: 'stop', label: 'Stop', run: () => { void service.act(cwd, { action: 'stop', pipeline: pipeline.id }).then(() => setTick(value => value + 1)).catch(() => {}) } }, open)
    return { text: `▤ ${pipeline.feature} · ${pipelineLine(pipeline)}`, warn: pipeline.status !== 'running', actions, stages }
  }
  if (!active) return { text: '▤ Spec Kit · no feature selected', warn: false, actions: [open], stages }
  const next = active.next
  const clarifications = active.insights.clarifications
  return {
    text: `▤ ${active.id} · next: ${STAGE_INFO[next.stage].label}${active.total ? ` · ${progressBar(active.done, active.total, 8)}` : ''}${clarifications ? ` · ▲ ${clarifications} to clarify` : ''}`,
    warn: clarifications > 0,
    actions: [
      { id: 'fill', label: `Compose /${next.stage}`, run: () => fill(next.command) },
      { id: 'send', label: 'Send', run: () => send(next.command) },
      open,
    ],
    stages,
  }
}
