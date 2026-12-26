'use client'
// State both Compound Engineering views share: the repository reading, the open document and its draft.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PluginCompoundService } from '../../lib/plugins/compound'
import type { PluginPlaybookService } from '../../lib/plugins/playbooks'
import type { PluginRunLaunchService } from '../../lib/plugins/runLaunch'
import type { RunPlaybook } from '../../lib/agentProtocol'
import type { CeAction, CeArtifact, CePlan, CeState } from '../../lib/compound/types'
import type { CeTab } from './model'

type ViewState = <T>(name: string, initial: T) => [T, (next: T | ((previous: T) => T)) => void]
export interface CeDraft { path: string; text: string; sha256: string }
const POLL_MS = 4_000
const text = (error: unknown) => error instanceof Error ? error.message : String(error)

export function useCompound(options: { service: PluginCompoundService; cwd: string; session?: string; useViewState: ViewState; playbooks?: PluginPlaybookService; launch?: PluginRunLaunchService }) {
  const { service, cwd, session, useViewState, playbooks, launch } = options
  const [state, setState] = useState<CeState | null>(null)
  const [tab, setTab] = useViewState<CeTab>('tab', 'overview')
  const [path, setPath] = useViewState<string | null>('document', null)
  const [query, setQuery] = useViewState('query', '')
  const [draft, setDraft] = useViewState<CeDraft | null>('draft', null)
  const [open, setOpen] = useViewState('editor-open', false)
  const [artifact, setArtifact] = useState<CeArtifact | null>(null)
  const [team, setTeam] = useState<{ plan: CePlan; playbook: RunPlaybook } | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const wanted = useRef(path)
  wanted.current = path

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const next = await service.read(cwd, session, signal)
      if (signal?.aborted) return
      setState(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
    } catch (error) { if (!signal?.aborted) setNotice(text(error)) }
  }, [service, cwd, session])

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

  const act = (action: CeAction, done?: string) => run(async () => {
    const result = await service.act(cwd, action)
    if (action.action === 'init') { const created = (result as { created: string[] }).created; return created.length ? `Initialized: ${created.length} files added` : 'Already initialized' }
    return done
  })
  const current = artifact && artifact.path === path ? artifact : null

  return {
    state, tab, path, query, setQuery, draft, notice, setNotice, busy, refresh,
    artifact: current,
    setTab: (next: CeTab) => { setTab(next); setPath(null); setTeam(null); setNotice('') },
    openDocument: (next: string | null) => { setPath(next); setNotice('') },
    initialize: () => act({ action: 'init' }),
    stopPipeline: () => state?.pipeline ? act({ action: 'stop', pipeline: state.pipeline.id }, 'Pipeline stopped') : Promise.resolve(false),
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
    canTeam: Boolean(playbooks && launch),
    planTeam: (plan: CePlan) => run(async () => { setTeam({ plan, playbook: await service.teamPlan(cwd, plan.path) }) }),
    cancelTeam: () => setTeam(null),
    saveTeam: () => run(async () => { if (!team || !playbooks) return; const saved = await playbooks.write(cwd, team.playbook, team.playbook.name); return `Playbook saved: ${saved.path}` }),
    launchTeam: () => run(async () => {
      if (!team || !playbooks || !launch || !state) return
      await playbooks.write(cwd, team.playbook, team.playbook.name)
      const defaults = launch.defaults
      await launch.start({
        prompt: `Implement ${team.plan.path} with the ${team.playbook.name} playbook.`, baseCwd: state.root, playbookName: team.playbook.name,
        provider: defaults?.provider ?? 'claude', providerInstanceId: defaults?.providerInstanceId, model: defaults?.model, effort: defaults?.effort,
        maxAgents: team.playbook.maxAgents, useWorktrees: true,
      })
      setTeam(null)
      return 'Team started. Follow it in the Coordinator.'
    }),
    installReview: (install: () => Promise<string>) => run(install),
  }
}
export type CompoundView = ReturnType<typeof useCompound>
