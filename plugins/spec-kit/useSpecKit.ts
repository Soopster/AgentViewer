'use client'
// State both Spec Kit views share: the repository reading, the open artifact and its draft.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PluginSpecKitService } from '../../lib/plugins/specKit'
import type { PluginPlaybookService } from '../../lib/plugins/playbooks'
import type { PluginRunLaunchService } from '../../lib/plugins/runLaunch'
import type { RunPlaybook } from '../../lib/agentProtocol'
import type { SpecArtifact, SpecKitAction, SpecKitState } from '../../lib/specKit/types'
import { parseChecklist, parseSpec, parseTasks } from '../../lib/specKit/parse'
import { tabArtifacts, type SpecTab } from './model'

type ViewState = <T>(name: string, initial: T) => [T, (next: T | ((previous: T) => T)) => void]
export interface SpecDraft { path: string; text: string; sha256: string }
const POLL_MS = 4_000
const text = (error: unknown) => error instanceof Error ? error.message : String(error)

export function useSpecKit(options: { service: PluginSpecKitService; cwd: string; session?: string; useViewState: ViewState; playbooks?: PluginPlaybookService; launch?: PluginRunLaunchService }) {
  const { service, cwd, session, useViewState, playbooks, launch } = options
  const [state, setState] = useState<SpecKitState | null>(null)
  const [tab, setTab] = useViewState<SpecTab>('tab', 'overview')
  const [picked, setPicked] = useViewState<Partial<Record<SpecTab, string>>>('artifact', {})
  const [draft, setDraft] = useViewState<SpecDraft | null>('draft', null)
  const [open, setOpen] = useViewState('editor-open', false)
  const [artifact, setArtifact] = useState<SpecArtifact | null>(null)
  const [team, setTeam] = useState<RunPlaybook | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const artifacts = tabArtifacts(state, tab)
  const path = artifacts.find(item => item.path === picked[tab])?.path ?? artifacts[0]?.path ?? null
  const wanted = useRef(path)
  wanted.current = path

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const next = await service.read(cwd, session, signal)
      if (signal?.aborted) return
      setState(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
    } catch (error) { if (!signal?.aborted) setNotice(text(error)) }
  }, [service, cwd, session])

  // Read beside the repository reading, not after it: a row can only be acted on once its file is here.
  const readOpen = useCallback(async (signal?: AbortSignal) => {
    const file = wanted.current
    if (!file) return
    try {
      const content = await service.artifact(cwd, file, signal)
      if (!signal?.aborted && wanted.current === file) setArtifact(previous => previous?.sha256 === content.sha256 && previous.path === content.path ? previous : content)
    } catch (error) { if (!signal?.aborted) setNotice(text(error)) }
  }, [service, cwd])

  useEffect(() => {
    const controller = new AbortController()
    const both = () => { void refresh(controller.signal); void readOpen(controller.signal) }
    both()
    const timer = setInterval(both, POLL_MS)
    return () => { controller.abort(); clearInterval(timer) }
  }, [refresh, readOpen, path])

  const run = useCallback(async (work: () => Promise<string | void>) => {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    try { const message = await work(); setNotice(message || ''); await Promise.all([refresh(), readOpen()]); return true }
    catch (error) { await Promise.all([refresh(), readOpen()]); setNotice(text(error)); return false }
    finally { lock.current = false; setBusy(false) }
  }, [refresh, readOpen])

  const act = (action: SpecKitAction, done?: string) => run(async () => {
    const result = await service.act(cwd, action)
    if (action.action === 'init') { const created = (result as { created: string[] }).created; return created.length ? `Initialized: ${created.length} files added` : 'Already initialized' }
    return done
  })
  const current = artifact?.path === path ? artifact : null
  const reading = () => { setNotice('Still reading the file. Try again.'); return Promise.resolve(false) }
  // Rows are numbered from the same bytes the write is guarded by, never from a separate reading.
  const live = useMemo(() => {
    const active = state?.active
    if (!active || !current) return state
    const kind = active.artifacts.find(item => item.path === current.path)?.kind
    const patch = kind === 'spec' ? { spec: parseSpec(current.content) } : kind === 'tasks' ? { tasks: parseTasks(current.content) }
      : kind === 'checklist' ? { checklists: active.checklists.map(list => { if (list.path !== current.path) return list; const items = parseChecklist(current.content); return { ...list, items, done: items.filter(item => item.done).length } }) } : null
    return patch ? { ...state!, active: { ...active, ...patch } } : state
  }, [state, current])

  return {
    state: live, ready: Boolean(current), tab, setTab: (next: SpecTab) => { setTab(next); setTeam(null); setNotice('') },
    artifacts, path, artifact: current, pick: (next: string) => setPicked(previous => ({ ...previous, [tab]: next })),
    draft, notice, setNotice, busy, refresh,
    initialize: () => act({ action: 'init' }),
    select: (feature: string) => { setTeam(null); return act({ action: 'select', feature, ...(session ? { session } : {}) }) },
    stopPipeline: () => state?.pipeline ? act({ action: 'stop', pipeline: state.pipeline.id }, 'Pipeline stopped') : Promise.resolve(false),
    toggle: (line: number, done: boolean) => current ? act({ action: 'toggle', path: current.path, line, done, sha256: current.sha256 }) : reading(),
    clarify: (index: number, answer: string) => current ? act({ action: 'clarify', path: current.path, index, answer, sha256: current.sha256 }, 'Answered') : reading(),
    editing: Boolean(open && draft && draft.path === path),
    edit: () => { if (!current) return; if (draft && draft.path !== current.path) { setNotice(`Unsaved edit in ${draft.path}. Save or discard it first.`); return } if (!draft) setDraft({ path: current.path, text: current.content, sha256: current.sha256 }); setOpen(true) },
    /** Leaves the editor; the draft stays. */
    closeEditor: () => setOpen(false),
    write: (value: string) => setDraft(previous => previous ? { ...previous, text: value } : previous),
    discard: () => { setDraft(null); setOpen(false); setNotice('') },
    /** A conflict keeps the draft; `reload` throws it away for what is on disk. */
    save: () => draft ? run(async () => { await service.act(cwd, { action: 'save', path: draft.path, content: draft.text, sha256: draft.sha256 }); setDraft(null); setOpen(false); return `Saved ${draft.path}` }) : Promise.resolve(false),
    reload: () => run(async () => { if (!draft) return; const fresh = await service.artifact(cwd, draft.path); setDraft({ path: fresh.path, text: fresh.content, sha256: fresh.sha256 }); return 'Reloaded from disk' }),
    team,
    canTeam: Boolean(playbooks && launch && state?.active?.tasks && state.active.tasks.done < state.active.tasks.total),
    planTeam: () => run(async () => { if (state?.active) setTeam(await service.teamPlan(cwd, state.active.id)) }),
    cancelTeam: () => setTeam(null),
    saveTeam: () => run(async () => { if (!team || !playbooks) return; const saved = await playbooks.write(cwd, team, team.name); return `Playbook saved: ${saved.path}` }),
    launchTeam: () => run(async () => {
      if (!team || !playbooks || !launch || !state) return
      await playbooks.write(cwd, team, team.name)
      const defaults = launch.defaults
      await launch.start({
        prompt: `Implement specs/${state.active!.id} with the ${team.name} playbook.`, baseCwd: state.root, playbookName: team.name,
        provider: defaults?.provider ?? 'claude', providerInstanceId: defaults?.providerInstanceId, model: defaults?.model, effort: defaults?.effort,
        maxAgents: team.maxAgents, useWorktrees: true,
      })
      setTeam(null)
      return 'Team started. Follow it in the Coordinator.'
    }),
  }
}
export type SpecKitView = ReturnType<typeof useSpecKit>
