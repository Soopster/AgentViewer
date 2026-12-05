'use client'
// The composer strip's reading and choices, shared by both renderers.
import { useEffect, useState } from 'react'
import type { PluginCompoundService } from '../../lib/plugins/compound'
import type { ComposerAccessoryProps } from '../../lib/plugins/composer'
import { ceSessionKey, type CeState } from '../../lib/compound/types'
import { isCeMessage } from '../../lib/compound/command'
import { count, draftSuggestions, pipelineAction, pipelineLine, skillCommand } from './model'

export interface StripAction { id: string; label: string; run: () => void }
export interface Strip { text: string; warn: boolean; actions: StripAction[]; skills: { name: string; run: () => void }[] }
const POLL_MS = 5_000

export function useCompoundStrip(service: PluginCompoundService, props: ComposerAccessoryProps): Strip | null {
  const [state, setState] = useState<CeState | null>(null)
  const [tick, setTick] = useState(0)
  const { cwd, visible, signal, draft } = props
  const session = ceSessionKey(props.session)
  const typing = isCeMessage(draft)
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

  const pipeline = state?.pipeline && state.pipeline.status !== 'done' ? state.pipeline : null
  // Quiet in a repository that has not asked for it.
  if (!cwd || !visible || !state || (!state.configured && !pipeline && !typing)) return null
  const composer = props.services.composer
  const text = draft.trim()
  /** The command, keeping whatever was already typed as its arguments. */
  const compose = (line: string) => typing || !text ? line : `${line.trimEnd()} ${text}`
  const fill = (line: string) => composer?.stageDraft?.(compose(line), draft)
  const open: StripAction = { id: 'open', label: 'Open', run: () => props.services.commands?.run('compound-open') }
  const skills = draftSuggestions(draft, state).map(name => ({ name, run: () => { composer?.stageDraft?.(skillCommand(name), draft) } }))
  if (pipeline) {
    const action = pipelineAction(pipeline)
    const actions: StripAction[] = []
    if (action) actions.push({ id: 'approve', label: action.label, run: () => { void composer?.sendDraft(action.command) } })
    if (pipeline.status === 'gate') actions.push({ id: 'revise', label: 'Revise', run: () => fill('/ce /revise ') })
    actions.push({ id: 'stop', label: 'Stop', run: () => { void service.act(cwd, { action: 'stop', pipeline: pipeline.id }).then(() => setTick(value => value + 1)).catch(() => {}) } }, open)
    return { text: `∞ ${pipelineLine(pipeline)}`, warn: pipeline.status !== 'running', actions, skills }
  }
  return {
    text: `∞ Compound · ${count(state.plans.length, 'plan')} · ${count(state.solutions.length, 'learning')}`, warn: false, skills,
    actions: [
      { id: 'brainstorm', label: 'Brainstorm', run: () => fill(skillCommand('ce-brainstorm')) },
      { id: 'compound', label: 'Compound', run: () => fill(skillCommand('ce-compound')) },
      open,
    ],
  }
}
