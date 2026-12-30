// State shared by the terminal and Web views: the list, the chosen project, and one way to change it.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PluginProjectsService } from '../../lib/plugins/projects'
import type {
  ProjectConversation,
  ProjectDetail,
  ProjectOperation,
  ProjectResult,
  ProjectView,
  ProjectSessionRef,
  ProjectsSnapshot,
  ThreadGroup,
} from '../../lib/projects/model'
import { setViewedSessions } from '../../lib/plugins/viewedSessions'
import { membershipOf, type ProjectTab } from './model'
import { subscribeProjectSeed, takeProjectSeed, type ProjectSeed } from './seed'

export type SeedSession = ProjectSessionRef & { title?: string; cwd: string }
type StateHook = <T>(name: string, initial: T) => [T, (value: T | ((previous: T) => T)) => void]

export function useProjects({
  service,
  useViewState,
  session,
  repository,
  visible = true,
}: {
  service: PluginProjectsService
  useViewState: StateHook
  session: SeedSession | null
  repository: string
  visible?: boolean
}) {
  const [snapshot, setSnapshot] = useState<ProjectsSnapshot | null>(null)
  const [detail, setDetail] = useState<{ id: string; value: ProjectDetail } | null>(null)
  const [selected, setSelected] = useViewState<string | null>('project', null)
  const [tab, setTab] = useViewState<ProjectTab>('tab', 'overview')
  const [showArchived, setShowArchived] = useViewState('archived', false)
  const [draft, setDraft] = useViewState('draft', '')
  const [reading, setReading] = useViewState<string | null>('reading', null)
  const [folded, setFolded] = useViewState<ThreadGroup[]>('folded', ['resolved'])
  const [bringing, setBringing] = useState<SeedSession | null>(null)
  const [notice, setNotice] = useState('')
  // What was done is said for a moment; what went wrong stays until it is dismissed.
  const [passing, setPassing] = useState('')
  useEffect(() => {
    if (!passing) return
    const timer = setTimeout(() => {
      setNotice((current) => (current === passing ? '' : current))
      setPassing('')
    }, 6000)
    return () => clearTimeout(timer)
  }, [passing])
  const [busy, setBusy] = useState(false)
  const last = useRef('')

  const projects = (snapshot?.projects ?? []).filter((project) => showArchived || project.status !== 'archived')
  const project = projects.find((item) => item.id === selected) ?? projects[0] ?? null
  const id = project?.id ?? null
  const wantsDetail = tab !== 'overview' && tab !== 'settings'

  const refresh = useCallback(async () => {
    const next = await service.read()
    // Equal answers keep the old value, so an idle panel does not redraw every poll.
    const text = JSON.stringify(next)
    if (text !== last.current) {
      last.current = text
      setSnapshot(next)
    }
  }, [service])
  const refreshDetail = useCallback(async () => {
    if (!id || !wantsDetail) return
    const value = await service.detail(id)
    setDetail((previous) => (previous?.id === id && JSON.stringify(previous.value) === JSON.stringify(value) ? previous : { id, value }))
  }, [service, id, wantsDetail])

  useEffect(() => {
    if (!visible) return
    let stopped = false
    const poll = () => {
      void Promise.all([refresh(), refreshDetail()]).catch((error) => {
        if (!stopped) setNotice(error instanceof Error ? error.message : String(error))
      })
    }
    poll()
    const timer = setInterval(poll, 3_000)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [visible, refresh, refreshDetail])

  const run = useCallback(
    async (operation: ProjectOperation): Promise<ProjectResult | null> => {
      setBusy(true)
      try {
        const result = await service.apply(operation)
        setNotice(result.message)
        setPassing(result.incomplete ? '' : result.message)
        if (operation.type === 'create' && result.project) {
          setSelected(result.project)
          setReading(null)
        }
        await Promise.all([refresh(), refreshDetail()])
        return result
      } catch (error) {
        setNotice(error instanceof Error ? error.message : String(error))
        return null
      } finally {
        setBusy(false)
      }
    },
    [service, refresh, refreshDetail, setSelected, setReading],
  )

  // This panel already says what its sessions need.
  const shown = project
    ? [project.coordinator.session, ...project.threads.map((thread) => thread.session)]
        .flatMap((item) => (item ? [`${item.provider}:${item.sessionId}`] : []))
        .join(' ')
    : ''
  const panel = useRef({}).current
  useEffect(() => {
    setViewedSessions(
      panel,
      visible && shown
        ? shown.split(' ').map((item) => {
            const at = item.indexOf(':')
            return { provider: item.slice(0, at) as ProjectSessionRef['provider'], sessionId: item.slice(at + 1) }
          })
        : [],
    )
    return () => setViewedSessions(panel, [])
  }, [panel, visible, shown])

  const home = session ? membershipOf(snapshot?.projects ?? [], session.sessionId) : null
  const fromSession = () => {
    if (!session) setNotice('Open a session first')
    else if (home) {
      setSelected(home.project)
      setNotice('That session already belongs to this project')
    } else setBringing(session)
  }
  /** The ways a session outside a project can come in. */
  const bringChoices: { label: string; detail: string; operation: ProjectOperation }[] = !bringing
    ? []
    : [
        ...(project?.status === 'active'
          ? [
              {
                label: `Move it into ${project.name} as a thread`,
                detail: 'It keeps its folder and history, and reports to the coordinator.',
                operation: { type: 'add-session' as const, project: project.id, session: bringing },
              },
              {
                label: `Have ${project.name}'s coordinator pick it up`,
                detail: 'The coordinator reads it and carries on; the session stays as it is.',
                operation: { type: 'pick-up' as const, project: project.id, session: bringing },
              },
            ]
          : []),
        {
          label: 'New project that goes on from it',
          detail: 'A new coordinator reads it and proposes a setup and threads.',
          operation: {
            type: 'create',
            name: (bringing.title || 'New project').slice(0, 80),
            repositories: repository ? [repository] : [],
            coordinator: { provider: bringing.provider },
            pickUp: bringing,
          },
        },
        {
          label: 'New project with it as the first thread',
          detail: 'It keeps its folder and history.',
          operation: {
            type: 'create',
            name: (bringing.title || 'New project').slice(0, 80),
            repositories: repository ? [repository] : [],
            coordinator: { provider: bringing.provider },
            fromSession: bringing,
          },
        },
      ]
  // Opening one of a project's sessions brings that project up; choosing another afterwards holds.
  const homeId = home?.project
  useEffect(() => {
    if (homeId) setSelected(homeId)
  }, [homeId, session?.sessionId]) // eslint-disable-line react-hooks/exhaustive-deps
  const takeSeed = (seed: ProjectSeed) => {
    if (seed.fromSession) fromSession()
    else if (seed.message) {
      if (id) void run({ type: 'message', project: id, text: seed.message })
      else {
        setDraft(seed.message)
        setNotice('Create a project first; your message is kept')
      }
    }
  }
  const seedRef = useRef(takeSeed)
  seedRef.current = takeSeed
  const loaded = snapshot !== null
  useEffect(() => {
    if (!loaded) return
    const waiting = takeProjectSeed()
    if (waiting) seedRef.current(waiting)
    return subscribeProjectSeed((seed) => seedRef.current(seed))
  }, [loaded])

  return {
    loaded,
    problems: snapshot?.problems ?? [],
    projects,
    project,
    detail: detail && detail.id === id ? detail.value : null,
    archivedCount: (snapshot?.projects ?? []).filter((item) => item.status === 'archived').length,
    select: (next: string) => {
      setSelected(next)
      if (next !== id) setReading(null)
    },
    reading,
    read: setReading,
    folded,
    fold: (group: ThreadGroup) => setFolded((previous) => (previous.includes(group) ? previous.filter((item) => item !== group) : [...previous, group])),
    bringing,
    bringChoices,
    stopBringing: () => setBringing(null),
    tab,
    setTab,
    showArchived,
    setShowArchived,
    draft,
    setDraft,
    refresh: () => {
      void refreshDetail().catch(() => {})
    },
    notice,
    setNotice,
    busy,
    run,
    fromSession,
  }
}

/** One conversation, kept fresh while it is on screen; quicker while it works. */
export function useConversation(
  service: PluginProjectsService,
  project: string | null,
  thread: string | null,
  { active, working, stamp }: { active: boolean; working: boolean; stamp: unknown },
): { conversation: ProjectConversation | null; error: string } {
  const key = `${project}:${thread ?? ''}`
  const [state, setState] = useState<{ key: string; conversation: ProjectConversation | null; error: string }>({ key, conversation: null, error: '' })
  useEffect(() => {
    if (!active || !project) return
    let stopped = false,
      reading = false
    const read = () => {
      if (reading) return
      reading = true
      void service
        .conversation(project, thread)
        .then(
          (conversation) => {
            if (!stopped)
              setState((previous) =>
                previous.key === key && !previous.error && JSON.stringify(previous.conversation) === JSON.stringify(conversation)
                  ? previous
                  : { key, conversation, error: '' },
              )
          },
          (error) => {
            if (!stopped)
              setState((previous) => ({
                key,
                conversation: previous.key === key ? previous.conversation : null,
                error: error instanceof Error ? error.message : String(error),
              }))
          },
        )
        .finally(() => {
          reading = false
        })
    }
    read()
    // A settled conversation only changes with its turn, which the stamp carries.
    const timer = setInterval(read, working ? 2_000 : 15_000)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [service, project, thread, key, active, working, stamp])
  return state.key === key ? state : { conversation: null, error: '' }
}

/** What each working thread is on, read less often than an open conversation. */
export function useActivity(service: PluginProjectsService, project: ProjectView | null, active: boolean): Record<string, string> {
  const [doing, setDoing] = useState<Record<string, string>>({})
  const id = project?.id ?? null,
    working = project
      ? project.threads
          .filter((thread) => thread.turn.state === 'running' && !thread.turn.needsInput && thread.session && !project.interrupted.includes(thread.id))
          .map((thread) => thread.id)
          .join(' ')
      : ''
  useEffect(() => {
    if (!active || !id || !working) return
    let stopped = false,
      reading = false
    const read = async () => {
      if (reading) return
      reading = true
      const next: Record<string, string> = {}
      for (const thread of working.split(' ')) {
        const text = await service.conversation(id, thread).then(
          (talk) => talk.doing,
          () => null,
        )
        if (stopped) return
        if (text) next[thread] = text
      }
      reading = false
      setDoing((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next))
    }
    void read()
    const timer = setInterval(() => {
      void read()
    }, 5_000)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [service, id, working, active])
  return doing
}
export type ProjectsView = ReturnType<typeof useProjects>
