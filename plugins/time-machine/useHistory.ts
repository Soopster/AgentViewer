import { useEffect, useState, useMemo, useRef } from 'react'
import { isAgentProvider } from '../../lib/provider'
import type { Session } from '../../lib/types'
import type {
  Moment,
  Timeline,
  Change,
  Conversation,
  TimeMachineService,
  Range,
  HistoryResults,
} from '../../lib/plugins/timeMachine'
import type { ProofService, ProofRun } from '../../lib/plugins/proof'
import type { PluginSessionNavigation } from '../../lib/plugins/bookmarks'
import type { PluginIdeService } from '../../lib/plugins/openInIde'
import { between, failed, interval, kind, questions, short, speeds, stamp, tabs } from './model'

type Services = {
  'time-machine'?: TimeMachineService
  repository?: { cwd: string }
  proof?: ProofService
  session?: { session: Session | null }
  composer?: { insertText?: (text: string) => void }
  'session-navigation'?: PluginSessionNavigation
  'open-in-ide'?: PluginIdeService
}
export type Mode = 'all' | 'session' | 'compare'
const initial = { query: '', provider: '', session: '', type: '', file: '', since: '', until: '', failed: false }
const sessionKey = (s: { provider?: string; sessionId?: string; providerInstanceId?: string }) =>
  [s.provider, s.providerInstanceId ?? s.provider, s.sessionId].join('/')
const empty: Moment[] = []
type ScopedState = <T>(name: string, initial: T) => [T, (next: T | ((previous: T) => T)) => void]
export function useHistory(
  services: Services,
  mode: Mode,
  close: () => void,
  useScoped: ScopedState,
  previewOverview = false,
) {
  const api = services['time-machine']!,
    cwd = services.repository!.cwd,
    proof = services.proof
  const [filters, setFilters] = useScoped('filters', {
    ...initial,
    session: mode === 'session' ? sessionKey(services.session?.session ?? {}) : '',
  })
  const [worktree, setWorktree] = useScoped('worktree', '')
  const [data, setData] = useState<Timeline>()
  const [older, setOlder] = useState<HistoryResults['older'] & { head?: string }>({ commits: [], more: false })
  const [paging, setPaging] = useState(false)
  const pageRequest = useRef<AbortController | null>(null)
  const [preview, setPreview] = useState<HistoryResults['previewBranch']>()
  const [previewError, setPreviewError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [live, setLive] = useScoped('live', mode === 'all')
  const [runs, setRuns] = useState<ProofRun[]>([])
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [playing, play] = useState(false)
  const [speed, setSpeed] = useScoped('speed', 1)
  const [zoom, setZoom] = useScoped('zoom', 3)
  const [quick, setQuick] = useScoped('quick', mode === 'compare')
  const [id, setId] = useScoped('id', '')
  const [tab, setTab] = useScoped<number>('tab', 0)
  const [a, setA] = useScoped<Moment | undefined>('a', undefined)
  const [b, setB] = useScoped<Moment | undefined>('b', undefined)
  const [compare, setCompare] = useScoped('compare', false)
  const [file, setFile] = useScoped('file', '')
  const [view, setView] = useScoped<'before' | 'after' | 'diff'>('view', 'diff')
  const [pending, setPending] = useState<Moment>()
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<string>()
  const draft = useRef<AbortController | null>(null)
  const [paths, setPaths] = useState<Set<string>>()
  const [proofError, setProofError] = useState(false)
  const cache = useRef(new Map<string, Change[]>())
  const [result, setResult] = useState<{ key: string; changes: Change[] }>()
  const [text, setText] = useState<{ key: string; text: string }>()
  const [context, setContext] = useState<{ id: string; value: Conversation | null }>()
  const [detailError, setDetailError] = useState('')
  const root = data?.root ?? cwd
  useEffect(
    () => () => draft.current?.abort(),
    [root, services.session?.session?.sessionId, services.session?.session?.providerInstanceId],
  )
  const head = data?.moments[0]?.parent
  const extended = !!head && older.head === head
  const more = extended ? older.more : data?.more
  const all = useMemo(
    () =>
      !data
        ? empty
        : !extended
          ? data.moments
          : [data.moments[0], ...[...data.moments.slice(1), ...older.commits].sort((a, b) => b.at - a.at)],
    [data, older, extended],
  )
  useEffect(() => () => pageRequest.current?.abort(), [root, head])
  async function loadOlder() {
    if (!head || !more || paging) return
    pause()
    setPaging(true)
    const c = new AbortController()
    pageRequest.current = c
    const commits = extended ? older.commits : []
    try {
      const next = await api(root, 'older', { head, skip: 100 + commits.length }, c.signal)
      if (!c.signal.aborted) setOlder({ head, commits: commits.concat(next.commits), more: next.more })
    } catch (e) {
      if (!c.signal.aborted) setNotice(String(e))
    } finally {
      setPaging(false)
    }
  }
  useEffect(() => {
    if (!pending) return
    const c = new AbortController()
    api(root, 'previewBranch', { id: pending.id }, c.signal)
      .then((result) => {
        if (!c.signal.aborted) setPreview(result)
      })
      .catch((e) => {
        if (!c.signal.aborted) setPreviewError(String(e))
      })
    return () => c.abort()
  }, [pending, root, api])
  const turns = useMemo(() => all.filter((m) => m.turn), [all])
  const pause = () => {
    play(false)
    setLive(false)
  }
  const filter = (patch: Partial<typeof initial>) => {
    pause()
    setFilters((old) => ({ ...old, ...patch }))
  }
  useEffect(() => {
    const controller = new AbortController(),
      signal = controller.signal

    const load = async () => {
      try {
        const next = await api(cwd, 'timeline', { limit: 100, worktree }, signal)
        if (signal.aborted) return
        setData(next)
        setError('')
        if (proof) {
          try {
            const snapshot = await proof.read(next.root, signal)
            if (!signal.aborted) {
              setRuns(snapshot.runs)
              setProofError(false)
            }
          } catch {
            if (!signal.aborted) setProofError(true)
          }
        }
      } catch (e) {
        if (!signal.aborted) setError(String(e))
      }
    }
    void load()
    return () => controller.abort()
  }, [cwd, api, proof, worktree, refresh])
  useEffect(() => {
    if (!live) return
    const timer = setTimeout(() => setRefresh((x) => x + 1), 15000)
    return () => clearTimeout(timer)
  }, [live, data, refresh])
  const readChanges = async (range: Range, signal: AbortSignal) => {
    const key = root + ':' + range.a + ':' + range.b
    const hit = cache.current.get(key)
    if (hit) return hit
    const changes = await api(root, 'changes', range, signal)
    if (!signal.aborted) {
      if (cache.current.size >= 150) cache.current.delete(cache.current.keys().next().value!)
      cache.current.set(key, changes)
    }
    return changes
  }
  useEffect(() => {
    setPaths(undefined)
    if (!filters.file || !data) return
    const c = new AbortController()
    const timer = setTimeout(async () => {
      const matches = new Set<string>()
      const todo = [...all]
      try {
        await Promise.all(
          Array.from({ length: 3 }, async () => {
            while (todo.length && !c.signal.aborted) {
              const m = todo.pop()!,
                range = interval(data, m)
              if (
                range &&
                (await readChanges(range, c.signal)).some((f) => f.path.toLowerCase().includes(filters.file.toLowerCase()))
              )
                matches.add(m.id)
            }
          }),
        )
        if (!c.signal.aborted) setPaths(matches)
      } catch (e) {
        if (!c.signal.aborted) setNotice(String(e))
      }
    }, 300)
    return () => {
      clearTimeout(timer)
      c.abort()
    }
  }, [filters.file, data, all])
  const end = (m: Moment) =>
    m.kind === 'turn' && m.turn?.checkoutVerified
      ? (all.findLast((x) => x.at > m.at && (x.turn?.checkoutVerified || x.kind === 'now'))?.at ?? Date.now() + 1)
      : (all[all.indexOf(m) - 1]?.at ?? Date.now() + 1)
  const list = useMemo(
    () =>
      all.filter((m) => {
        const f = filters
        return (
          (!f.query ||
            [m.label, m.sha, m.branch, m.turn?.sessionId].join(' ').toLowerCase().includes(f.query.toLowerCase())) &&
          (!f.type || m.kind === f.type) &&
          (!f.provider || m.turn?.provider === f.provider) &&
          (!f.session || (!!m.turn && sessionKey(m.turn) === f.session)) &&
          (!f.since || m.at >= Date.parse(f.since + 'T00:00:00')) &&
          (!f.until || m.at <= Date.parse(f.until + 'T23:59:59.999')) &&
          (!paths || paths.has(m.id)) &&
          (!f.failed || between(runs, m.at, end(m)).some(failed))
        )
      }),
    [all, filters, paths, runs],
  )
  const selected: Moment | undefined =
    list.find((m) => m.id === id) ?? list[quick && list[0]?.kind === 'now' && list.length > 1 ? 1 : 0]
  const index = selected ? list.indexOf(selected) : -1
  const start = compare ? a : quick && !a && selected?.kind !== 'now' ? selected : undefined
  const finish = compare ? b : start ? all[0] : undefined
  const range = start && finish ? { a: start.sha, b: finish.sha } : selected && data ? interval(data, selected) : null
  const snapshotOnly = !start && selected?.kind === 'turn' && !selected.turn?.checkoutVerified
  const basis = snapshotOnly
    ? 'Before prompt · ' + (selected.parent?.slice(0, 8) ?? 'empty tree') + ' → ' + selected.sha.slice(0, 8)
    : ''
  const key = range ? JSON.stringify([root, range.a, range.b]) : ''
  const changes = result?.key === key ? result.changes : []
  const active = changes.find((f) => f.path === file) ?? changes[0]
  const previewMode = tab===0?'diff':view
  const fileKey = JSON.stringify([key, active?.path, previewMode])
  const exchange = context?.id === selected?.id ? context?.value : undefined
  const from = start?.at ?? selected?.at ?? 0,
    to = finish?.at ?? (selected ? end(selected) : 0)
  const checks = between(runs, from, to)
  const activity = all.filter((m) => m.at >= Math.min(from, to) && m.at < Math.max(from, to) && m.kind !== 'now')
  useEffect(() => {
    setDetailError('')
    if (!range) return
    const c = new AbortController()
    const timer = setTimeout(
      () =>
        void readChanges(range, c.signal)
          .then((changes) => {
            if (!c.signal.aborted) setResult({ key, changes })
          })
          .catch((e) => {
            if (!c.signal.aborted) setDetailError(String(e))
          }),
      65,
    )
    return () => {
      clearTimeout(timer)
      c.abort()
    }
  }, [key])
  useEffect(() => {
    if (!range || !active || (tab !== 1 && !(previewOverview && tab === 0))) return
    const c = new AbortController()
    const timer = setTimeout(
      () =>
        void api(root, 'file', { ...range, view:previewMode, path: active.path }, c.signal)
          .then((text) => {
            if (!c.signal.aborted) setText({ key: fileKey, text })
          })
          .catch((e) => {
            if (!c.signal.aborted) setText({ key: fileKey, text: String(e) })
          }),
      65,
    )
    return () => {
      clearTimeout(timer)
      c.abort()
    }
  }, [fileKey, tab, api, previewOverview])
  useEffect(() => {
    if (!selected?.turn) return
    const c = new AbortController()
    const timer = setTimeout(
      () =>
        void api(root, 'context', { ref: selected.id }, c.signal)
          .catch(() => null)
          .then((value) => {
            if (!c.signal.aborted) setContext({ id: selected.id, value })
          }),
      150,
    )
    return () => {
      clearTimeout(timer)
      c.abort()
    }
  }, [selected?.id, root, api])
  function select(m?: Moment) {
    if (!m) return
    pause()
    setCompare(false)
    setId(m.id)
    setNotice('')
    setFile('')
  }
  useEffect(() => {
    if (!playing) return
    if (index <= 0) {
      play(false)
      return
    }
    const timer = setTimeout(() => {
      setId(list[index - 1].id)
      setFile('')
    }, 2000 / speed)
    return () => clearTimeout(timer)
  }, [playing, index, speed, list])
  function step(delta: number) {
    select(list[Math.max(0, Math.min(index + delta, list.length - 1))])
  }
  function pin(which: 'A' | 'B', target = selected) {
    if (!target) return
    pause()
    setCompare(false)
    if (which === 'A') {
      setA(target)
      if (mode === 'compare' && !b) setB(all[0])
    } else setB(target)
    setNotice(which + ' pinned · ' + short(target))
  }
  function toggleCompare() {
    pause()
    if (compare) {
      setCompare(false)
      setQuick(false)
      return
    }
    if (!a && !selected) return
    setA(a ?? selected)
    setB(b ?? all[0])
    setCompare(true)
    setNotice('')
    setTab(1)
  }
  function switchTree(path: string) {
    pause()
    setData(undefined)
    setRuns([])
    setA(undefined)
    setB(undefined)
    setCompare(false)
    setId('')
    setWorktree(path)
    setOlder({ commits: [], more: false })
    setFilters(initial)
    setPending(undefined)
  }
  function branch() {
    if (!selected || selected.kind === 'now') {
      setNotice('Choose a checkpoint or commit first')
      return
    }
    pause()
    setPreview(undefined)
    setPreviewError('')
    setPending(selected)
    setCreated(undefined)
  }
  async function create() {
    if (!pending || busy || !preview) return
    setBusy(true)
    try {
      const task = await api(root, 'branch', { id: pending.id })
      setCreated(task.path)
      setNotice(task.branch + ' · ' + task.path)
      setRefresh((x) => x + 1)
    } catch (e) {
      setNotice(String(e))
    } finally {
      setPending(undefined)
      setBusy(false)
    }
  }
  function open() {
    const t = selected?.turn
    if (!t?.sessionId || !t.providerInstanceId || !isAgentProvider(t.provider) || !services['session-navigation']) {
      setNotice('No unambiguous session link')
      return
    }
    services['session-navigation'].open(
      { provider: t.provider, sessionId: t.sessionId, providerInstanceId: t.providerInstanceId },
      exchange?.inferred ? undefined : exchange?.uuid,
    )
    close()
  }
  async function ask(question = questions[0]) {
    const insert = services.composer?.insertText
    if (!insert || !range) {
      setNotice('Open a session composer and select a range first')
      return
    }
    pause()
    draft.current?.abort()
    const controller = new AbortController()
    draft.current = controller
    try {
      const files = await readChanges(range, controller.signal)
      const selectedFile = active ?? files[0]
      const excerpt = selectedFile
        ? await api(root, 'file', { ...range, path: selectedFile.path, view: 'diff' }, controller.signal)
        : ''
      if (controller.signal.aborted) return
      insert(
        [
          question + ' in ' + root,
          'Snapshots ' + range.a + ' → ' + range.b,
          ...(snapshotOnly
            ? ['These edits were already present before this prompt. The original checkout is uncertain.']
            : []),
          ...activity.slice(0, 12).map((m) => stamp(m.at) + ' ' + kind(m) + ' ' + m.label),
          ...files.slice(0, 50).map((f) => f.status + ' ' + f.path),
          ...checks.slice(0, 5).map(checkLabel),
          excerpt.slice(0, 8000),
          'Excerpts may be incomplete. Verify attribution and check results before drawing conclusions.',
        ].join('\n'),
      )
      close()
    } catch (e) {
      if (!controller.signal.aborted) setNotice(String(e))
    }
  }
  const checkLabel = (r: ProofRun) =>
    stamp(r.createdAt) +
    ' · ' +
    r.results
      .map(
        (x) =>
          x.check.label +
          ' ' +
          x.status +
          (x.finishedAt && x.startedAt ? ' (' + ((x.finishedAt - x.startedAt) / 1000).toFixed(1) + 's)' : ''),
      )
      .join(', ')
  const summary = changes.reduce((s, c) => ({ added: s.added + c.added, removed: s.removed + c.removed }), {
    added: 0,
    removed: 0,
  })
  const status =
    error ||
    detailError ||
    (!data
      ? 'Loading history…'
      : !selected
        ? 'No matching moments'
        : !range
          ? 'Snapshot unavailable'
          : result?.key !== key
            ? 'Reading changes…'
            : filters.file && !paths
              ? 'Filtering paths…'
              : changes.length + (changes.length === 1 ? ' file  +' : ' files  +') + summary.added + '  −' + summary.removed)
  function keypress(k: string) {
    switch (k) {
      case 'left':
      case 'up':
        step(1)
        break
      case 'right':
      case 'down':
        step(-1)
        break
      case 'home':
        select(list.at(-1))
        break
      case 'end':
        select(list[0])
        break
      case 'space':
        setLive(false)
        setCompare(false)
        if (!playing && index === 0) setId(list.at(-1)?.id ?? '')
        play(!playing)
        break
      case 'l':
        if (!live) {
          setRefresh((x) => x + 1)
          setQuick(false)
        }
        setLive(!live)
        setCompare(false)
        setId('')
        play(false)
        break
      case 'a':
      case 'b':
        pin(k === 'a' ? 'A' : 'B')
        break
      case 'c':
        toggleCompare()
        break
      case 'w':
        branch()
        break
      case 'o':
        open()
        break
      case '+':
      case '=':
        setZoom(Math.max(0, zoom - 1))
        break
      case '-':
        setZoom(Math.min(3, zoom + 1))
        break
      case 's':
        setSpeed(speeds[(speeds.indexOf(speed) + 1) % speeds.length])
        break
      case 'r':
        setRefresh((x) => x + 1)
        break
      case 'm':
        void loadOlder()
        break
      case 'escape':
        if (compare) {
          setCompare(false)
          setQuick(false)
        } else close()
        break
      default:
        return false
    }
    return true
  }
  const overviewFiles = tab === 0 ? changes.slice(0, 50) : []
  const notes = selected
    ? [
        stamp(selected.at) + ' · ' + short(selected) + (selected.branch ? ' · ' + selected.branch : ''),
        selected.label,
        ...(start && finish
          ? [short(start) + ' → ' + short(finish), activity.length + ' loaded events · ' + checks.length + ' checks']
          : selected.turn
            ? snapshotOnly
              ? [
                  'These changes were already present before the prompt. The original checkout is uncertain, so later edits are excluded.',
                ]
              : [
                  'Snapshot before prompt. Interval may include other edits.',
                  'Until next retained checkpoint or working tree.',
                ]
            : [selected.kind === 'now' ? 'Changes since HEAD' : 'Changes since first parent']),
        ...(tab === 2
          ? [
              selected.turn?.sessionId ?? '',
              ...(start && finish ? activity.slice(0, 40).map((m) => stamp(m.at) + ' · ' + kind(m) + ' · ' + m.label) : []),
              exchange ? (exchange.inferred ? 'Inferred prompt match' : 'Indexed prompt') : 'No indexed exchange available',
              exchange?.prompt ?? '',
              exchange?.response ?? '',
              ...(exchange?.files ?? []).map((x) => 'Recorded edit · ' + x),
            ]
          : tab === 3
            ? [
                'Nearby receipts · timing alone does not verify a snapshot.',
                ...checks.map(checkLabel),
                ...(!checks.length ? [proofError ? 'Proof unavailable' : 'No receipts in this interval'] : []),
              ]
            : []),
      ].filter(Boolean)
    : []
  return {
    basis,
    more,
    paging,
    branchInfo: preview,
    previewError,
    overviewFiles,
    all,
    list,
    selected,
    index,
    root,
    data,
    filters,
    filter,
    reset: () => filter(initial),
    turns,
    sessionKey,
    runs,
    live,
    playing,
    speed,
    zoom,
    setZoom,
    tab,
    setTab,
    tabs,
    select,
    pin,
    pause,
    keypress,
    compare,
    a,
    b,
    start,
    finish,
    swap: () => {
      setA(finish)
      setB(start)
      setCompare(true)
    },
    switchTree,
    changes,
    active,
    file,
    setFile,
    view,
    setView,
    preview: text?.key === fileKey ? text.text : 'Loading…',
    status,
    notes,
    notice,
    setNotice,
    pending,
    setPending,
    create,
    busy,
    created,
    ask,
    openIde: () => created && services['open-in-ide']?.open({ path: created }).catch((e) => setNotice(String(e))),
    canIde: !!services['open-in-ide'],
    canAsk: !!services.composer?.insertText,
  }
}
export type HistoryModel = ReturnType<typeof useHistory>
