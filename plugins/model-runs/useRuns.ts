import { useEffect, useRef, useState } from 'react'
import { useSteadyState } from '../../lib/plugins/steady'
import type { Candidate, ModelChoice, ModelRunsService, Review, RunBoard } from '../../lib/plugins/modelRuns'
import type { PluginSessionNavigation } from '../../lib/plugins/bookmarks'

export function summary(item: Candidate, started: number) {
  const duration = item.status === 'interrupted' ? '' : ' · ' + Math.max(0, Math.round(((item.finished ?? Date.now()) - started) / 1000)) + 's'
  return (
    item.status +
    duration +
    (item.files == null ? '' : ' · ' + item.files + (item.files === 1 ? ' file' : ' files')) +
    (item.cost == null ? '' : ' · ~$' + item.cost.toFixed(3))
  )
}
export function useRuns(cwd: string, service: ModelRunsService, navigation?: PluginSessionNavigation) {
  const [board, setBoard] = useSteadyState<RunBoard>({ accounts: [], runs: [] })
  const [choices, setChoices] = useState<ModelChoice[]>([])
  const [models, setModels] = useState<Record<string, string[]>>({})
  const [prompt, setPrompt] = useState('')
  const [id, setId] = useState('')
  const [index, setIndex] = useState(0)
  const [review, setReview] = useState<Review>()
  const [armed, arm] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const generation = useRef(0)
  const run = board.runs.find((r) => r.id === id)
  const item = run?.candidates[index]
  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      const epoch = generation.current
      let delay = 2500
      try {
        const { board: next } = await service(cwd, { action: 'list' }, controller.signal)
        if (!controller.signal.aborted && next && epoch === generation.current && !lock.current) {
          if (next.runs.every((r) => r.settled)) delay = 30000
          setBoard(next)
          setChoices((previous) =>
            previous.length
              ? previous
              : [0, 1].map((i) => ({
                  account: next.accounts[i]?.id ?? next.accounts[0]?.id ?? '',
                  model: '',
                })),
          )
        }
      } catch (e) {
        if (!controller.signal.aborted) setError(String(e))
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, delay)
    }
    void poll()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [cwd, service, id])

  function select(next: string, candidate = 0) {
    if (lock.current) return
    setId(next)
    setIndex(candidate)
    setReview(undefined)
    arm(false)
    setError('')
  }
  function change(i: number, choice: ModelChoice) {
    setChoices((old) => old.map((row, n) => (n === i ? choice : row)))
  }
  function add() {
    if (choices.length >= 4) return
    const next = board.accounts.find((a) => !choices.some((row) => row.account === a.id)) ?? board.accounts[0]
    if (next) setChoices([...choices, { account: next.id, model: '' }])
  }
  async function perform(task: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    generation.current++
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      generation.current++
      lock.current = false
      setBusy(false)
      arm(false)
    }
  }
  const discover = (account: string) =>
    perform(async () => {
      const { models: options } = await service(cwd, { action: 'models', account })
      if (!options?.length) throw new Error('No models listed. Enter a model ID or leave blank for the account default.')
      setModels((prev) => ({ ...prev, [account]: options }))
    })
  const start = () =>
    perform(async () => {
      const { run: created } = await service(cwd, { action: 'start', prompt, choices })
      if (!created) throw new Error('Run was not accepted')
      setBoard((old) => ({ ...old, runs: [created, ...old.runs] }))
      setId(created.id)
      setIndex(0)
      setReview(undefined)
      setPrompt('')
    })
  const inspect = () =>
    perform(async () => {
      setReview(undefined)
      setReview((await service(cwd, { action: 'review', id, index })).review)
    })
  const canStage = Boolean(run && run.staged === undefined && run.settled && item?.status === 'complete' && review?.files)
  function stage() {
    if (!canStage || !review) return
    if (!armed) {
      arm(true)
      return
    }
    void perform(async () => {
      const { run: updated } = await service(cwd, { action: 'stage', id, index, revision: review.revision })
      if (updated) setBoard((old) => ({ ...old, runs: old.runs.map((r) => (r.id === id ? updated : r)) }))
    })
  }
  const open =
    navigation && item?.sessionId
      ? () =>
          navigation.open({
            provider: item.provider,
            providerInstanceId: item.account,
            sessionId: item.sessionId!,
          })
      : undefined
  return {
    board,
    choices,
    setChoices,
    change,
    add,
    models,
    discover,
    prompt,
    setPrompt,
    id,
    index,
    run,
    item,
    review,
    armed,
    arm,
    error,
    busy,
    select,
    start,
    inspect,
    canStage,
    stage,
    open,
  }
}
