import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { PluginSessionNavigation } from '../../lib/plugins/bookmarks'
import type { PluginWorkspaceNavigation } from '../../lib/plugins/workspaceNavigation'
import {
  filterHerdrAgents,
  targetKey,
  type HerdrAgent,
  type HerdrConversation,
  type HerdrDetail,
  type HerdrIntent,
  type HerdrService,
  type HerdrSession,
  type HerdrState,
  type HerdrTarget,
} from '../../lib/herdr/types'

type Inventory = { endpoint: string; agents: HerdrAgent[]; error?: string }
type DetailSection = 'terminal' | 'conversation' | 'team'

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Herdr request failed.'
}

type ScopedState = <T>(name: string, initial: T) => [T, Dispatch<SetStateAction<T>>]

export function useHerdr(
  service: HerdrService,
  sessionNavigation: PluginSessionNavigation,
  workspaceNavigation: PluginWorkspaceNavigation,
  useScopedState: ScopedState,
  intent?: HerdrIntent,
  onFocus?: () => void,
) {
  const [endpoint, setEndpoint] = useScopedState('endpoint', intent?.endpoint ?? '')
  const [query, setQuery] = useScopedState('query', '')
  const [state, setState] = useScopedState<HerdrState | ''>('state', '')
  const [selection, setSelection] = useScopedState('selection', intent?.pane ? targetKey(intent) : '')
  const [instance, setInstance] = useScopedState('instance', '')
  const [section, setSection] = useScopedState<DetailSection>('section', intent?.view === 'overview' || !intent ? 'terminal' : intent.view)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const { sessions, inventory, error } = useHerdrInventory(service, endpoint, setEndpoint, revision)
  const agents = inventory?.endpoint === endpoint ? inventory.agents : []
  const filtered = filterHerdrAgents(agents, query, state)
  const groups = new Map<string, HerdrAgent[]>()
  for (const agent of filtered) {
    const group = groups.get(agent.workspace)
    if (group) group.push(agent)
    else groups.set(agent.workspace, [agent])
  }
  const selected = filtered.find((agent) => targetKey(agent) === selection) ?? (!selection ? filtered[0] : undefined)
  const key = selected ? JSON.stringify([selected.endpoint, selected.pane, selected.terminal, selected.session, selected.cwd]) : ''
  const pane = selected?.pane
  const terminal = selected?.terminal
  const selectedTarget = useMemo(() => (pane && terminal ? { endpoint, pane, terminal } : null), [endpoint, pane, terminal])
  const stale = inventory?.endpoint === endpoint && Boolean(inventory.error)
  const { details, setDetails, preview } = usePaneData(service, selectedTarget, key, section, stale, revision)
  const detail = details?.key === key ? details.value : undefined
  const previewText = preview?.key === key ? preview.value : undefined
  const conversation =
    detail?.conversations.find((match) => match.providerInstanceId === instance) ?? (detail?.conversations.length === 1 ? detail.conversations[0] : undefined)
  const current = useRef<AbortController | null>(null)
  const requestIds = useRef(new Map<string, string>())

  useLayoutEffect(() => {
    const controller = new AbortController()
    current.current = controller
    return () => {
      controller.abort()
    }
  }, [key, stale, section])

  function chooseEndpoint(next: string) {
    setEndpoint(next)
    setSelection('')
    setInstance('')
    setNotice('')
  }

  function select(agent: HerdrAgent) {
    setSelection(targetKey(agent))
    setInstance('')
    setNotice('')
  }

  async function act(action: 'focus' | 'transcript' | 'git' | 'team') {
    if (!selected || stale || busy) return
    const scope = current.current
    if (!scope || scope.signal.aborted) return
    const signal = scope.signal
    const target = { endpoint: selected.endpoint, pane: selected.pane, terminal: selected.terminal }
    setBusy(true)
    setNotice('')
    try {
      if (action === 'focus') {
        await service.focus(target)
        if (!signal.aborted) {
          setNotice('Focused in Herdr.')
          onFocus?.()
        }
        return
      }
      if (action === 'git') {
        const cwd = await service.repository(target, signal)
        if (signal.aborted) return
        if (!cwd) throw new Error('This pane is outside a Git worktree.')
        workspaceNavigation.openGit(cwd)
        return
      }
      const fresh = await service.detail(target, signal)
      if (signal.aborted) return
      setDetails({ key, value: fresh })
      const match =
        fresh.conversations.find((candidate) => sameConversation(candidate, conversation)) ??
        (section === 'terminal' && fresh.conversations.length === 1 ? fresh.conversations[0] : undefined)
      if (!match) throw new Error('Choose a verified provider conversation first.')
      if (action === 'transcript') {
        sessionNavigation.open(match)
        return
      }
      if (match.runId) {
        workspaceNavigation.openRun(match.runId)
        return
      }
      if (!fresh.cwd) throw new Error('This pane is outside a Git worktree.')
      const sourceKey = JSON.stringify([match.provider, match.providerInstanceId, match.sessionId])
      const requestId = requestIds.current.get(sourceKey) ?? globalThis.crypto.randomUUID()
      if (match.launchPending && !requestIds.current.has(sourceKey)) throw new Error('The previous team launch is unresolved. Refresh to check its status.')
      requestIds.current.set(sourceKey, requestId)
      workspaceNavigation.openWorkflow(fresh.cwd, {
        defaults: { provider: match.provider, providerInstanceId: match.providerInstanceId },
        notice: 'Start creates a separate lead. Your Herdr pane keeps running.',
        start: async (params, signal) => {
          signal?.throwIfAborted()
          return service.launch({ target, conversation: match, requestId, params })
        },
      })
    } catch (error) {
      if (!signal.aborted) setNotice(message(error))
    } finally {
      setBusy(false)
    }
  }

  return {
    sessions,
    endpoint,
    chooseEndpoint,
    filtered,
    groups,
    selected,
    select,
    query,
    setQuery,
    state,
    setState,
    section,
    setSection,
    detail,
    conversation,
    instance,
    setInstance,
    stale,
    busy,
    notice,
    act,
    error: (inventory?.endpoint === endpoint ? inventory.error : undefined) ?? error,
    detailError: details?.key === key ? details.error : undefined,
    previewError: preview?.key === key ? preview.error : undefined,
    previewText,
    loading: !error && (!inventory || inventory.endpoint !== endpoint),
    refresh: () => setRevision((value) => value + 1),
  }
}

function sameConversation(left: HerdrConversation, right: HerdrConversation | undefined) {
  return left.provider === right?.provider && left.providerInstanceId === right.providerInstanceId && left.sessionId === right.sessionId
}

function useHerdrInventory(service: HerdrService, endpoint: string, setEndpoint: Dispatch<SetStateAction<string>>, revision: number) {
  const [sessions, setSessions] = useState<HerdrSession[]>([])
  const [inventory, setInventory] = useState<Inventory>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let subscribed = true
    let pending = false
    const refresh = () => {
      if (pending) return
      pending = true
      void service
        .sessions(signal)
        .then((next) => {
          if (!subscribed) return undefined
          setSessions(next)
          setError('')
          if (endpoint) return service.agents(endpoint, signal)
          setEndpoint(next.find((session) => session.name === 'default')?.endpoint ?? next[0]?.endpoint ?? '')
          return undefined
        })
        .then((agents) => {
          if (subscribed && agents) setInventory({ endpoint, agents })
        })
        .catch((error) => {
          if (!subscribed) return
          if (!endpoint) setError(message(error))
          else setInventory((previous) => ({ endpoint, agents: previous?.endpoint === endpoint ? previous.agents : [], error: message(error) }))
        })
        .finally(() => {
          pending = false
        })
    }
    refresh()
    const timer = setInterval(refresh, 3000)
    return () => {
      subscribed = false
      controller.abort()
      clearInterval(timer)
    }
  }, [endpoint, revision, service, setEndpoint])
  return { sessions, inventory, error }
}

function usePaneData(service: HerdrService, target: HerdrTarget | null, key: string, section: DetailSection, stale: boolean, revision: number) {
  const [details, setDetails] = useState<{ key: string; value?: HerdrDetail; error?: string }>()
  const [preview, setPreview] = useState<{ key: string; value?: string; error?: string }>()
  useEffect(() => {
    if (!target || stale) return
    const controller = new AbortController()
    const { signal } = controller
    let subscribed = true
    let pending = false
    const terminal = section === 'terminal'
    const refresh = () => {
      if (pending) return
      pending = true
      const read = terminal
        ? service.preview(target, signal).then((value) => {
            if (subscribed) setPreview({ key, value })
          })
        : service.detail(target, signal).then((value) => {
            if (subscribed) setDetails({ key, value })
          })
      void read
        .catch((error) => {
          if (subscribed) (terminal ? setPreview : setDetails)({ key, error: message(error) })
        })
        .finally(() => {
          pending = false
        })
    }
    refresh()
    const timer = setInterval(refresh, terminal ? 3000 : 6000)
    return () => {
      subscribed = false
      controller.abort()
      clearInterval(timer)
    }
  }, [key, target, stale, section, revision, service])
  return { details, setDetails, preview }
}
