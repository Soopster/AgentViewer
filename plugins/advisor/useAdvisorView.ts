import { useCallback, useEffect, useRef, useState } from 'react'
import { advisorSettingRows, type AdvisorAnswer, type AdvisorService, type AdvisorSessionRef, type AdvisorSnapshot } from '../../lib/plugins/advisor'

const CONFIRM_MS = 4000

export type AdvisorViewInput = {
  service: AdvisorService
  cwd: string
  session: AdvisorSessionRef | null
  insert?: (text: string) => void
}

/** Everything both renderers share: settings, history, and a manual consultation that spends usage only on a second press. */
export function useAdvisorView({ service, cwd, session, insert }: AdvisorViewInput) {
  const [snapshot, setSnapshot] = useState<AdvisorSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [row, setRow] = useState(0)
  const [asking, setAsking] = useState(false)
  const [answer, setAnswer] = useState<AdvisorAnswer | null>(null)
  const [armed, setArmed] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const sessionKey = session ? `${session.provider ?? ''}:${session.sessionId}` : ''

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const next = await service.read(session, signal)
        if (!alive.current || signal?.aborted) return
        setSnapshot(next)
        setError(null)
      } catch (cause) {
        if (alive.current && !signal?.aborted) setError(cause instanceof Error ? cause.message : String(cause))
      }
      // `session` is read through its key so a fresh object per render does not refetch.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },
    [service, sessionKey],
  )
  useEffect(() => {
    const controller = new AbortController()
    void refresh(controller.signal)
    return () => controller.abort()
  }, [refresh])
  useEffect(() => {
    if (!armed) return
    const timer = setTimeout(() => setArmed(false), CONFIRM_MS)
    return () => clearTimeout(timer)
  }, [armed])

  const rows = snapshot ? advisorSettingRows(snapshot.config) : []
  const selectedRow = Math.min(row, Math.max(0, rows.length - 1))

  const change = useCallback(
    async (index: number, direction: 1 | -1) => {
      if (!snapshot) return
      const target = advisorSettingRows(snapshot.config)[index]
      if (!target) return
      setNotice('')
      try {
        await service.configure(target.change(snapshot.config, direction))
        await refresh()
      } catch (cause) {
        if (alive.current) setNotice(cause instanceof Error ? cause.message : String(cause))
      }
    },
    [snapshot, service, refresh],
  )

  /** A consultation sends this session's conversation and the repository's changes to another model: confirm first. */
  const ask = useCallback(
    async (question?: string) => {
      if (asking) return
      if (!armed) {
        setArmed(true)
        setNotice(`Press again to send this ${session ? 'session and ' : ''}project's context to the advisor.`)
        return
      }
      setArmed(false)
      setAsking(true)
      setNotice('Asking the advisor…')
      setAnswer(null)
      try {
        const result = await service.ask({ cwd, session, ...(question?.trim() ? { question } : {}) })
        if (alive.current) {
          setAnswer(result)
          setNotice('')
        }
        await refresh()
      } catch (cause) {
        if (alive.current) setNotice(cause instanceof Error ? cause.message : String(cause))
      } finally {
        if (alive.current) setAsking(false)
      }
    },
    [asking, armed, service, cwd, session, refresh],
  )

  /** Accepting a suggestion is the only way an agent's idea changes a setting, and it is the person's press that does it. */
  const resolve = useCallback(
    async (accept: boolean) => {
      const proposal = snapshot?.proposals[0]
      if (!proposal) return
      try {
        await service.resolve(proposal.id, accept)
        setNotice(accept ? `Applied: ${proposal.setting} = ${proposal.value}` : 'Suggestion dismissed.')
        await refresh()
      } catch (cause) {
        if (alive.current) setNotice(cause instanceof Error ? cause.message : String(cause))
      }
    },
    [snapshot, service, refresh],
  )

  const toComposer = () => {
    if (!answer) return
    if (!insert) {
      setNotice('Open a session composer to send the advice there.')
      return
    }
    insert(`An advisor reviewed this and said:\n\n${answer.text}\n\nConsider it, then decide what to adopt.`)
    setNotice('Advice added to the composer; review it before sending.')
  }

  return {
    snapshot,
    rows,
    row: selectedRow,
    error,
    notice,
    asking,
    answer,
    armed,
    refresh,
    change,
    ask,
    toComposer,
    resolve,
    selectRow: setRow,
    moveRow: (delta: number) => setRow(Math.max(0, Math.min(rows.length - 1, selectedRow + delta))),
  }
}
export type AdvisorViewState = ReturnType<typeof useAdvisorView>

export const pct = (part: number, total: number) => (total ? `${Math.round((part / total) * 100)}%` : '–')
export function statsLine(snapshot: AdvisorSnapshot): string {
  const { stats } = snapshot
  if (!stats.consultations) return 'No consultations yet.'
  const decided = stats.adopted + stats.rejected
  const validated = stats.validated
  return `${stats.consultations} consultation${stats.consultations === 1 ? '' : 's'} · ${stats.sound} sound${decided ? ` · adopted ${stats.adopted}/${decided}` : ''}${validated.adopted.total ? ` · passed after adopting ${pct(validated.adopted.passed, validated.adopted.total)}` : ''}${validated.rejected.total ? ` · after rejecting ${pct(validated.rejected.passed, validated.rejected.total)}` : ''}`
}
