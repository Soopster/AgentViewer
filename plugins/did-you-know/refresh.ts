import { FACTS_REFRESH_ERROR, FACTS_REFRESH_MS, FactsRefreshError, type FactsSnapshot, type FactsTarget, type LoadFacts } from '../../lib/didYouKnow/model'

export type FactsUpdate = { pending: boolean; error: string | null; snapshot?: FactsSnapshot }

export function watchFacts(target: FactsTarget, load: LoadFacts, update: (state: FactsUpdate) => void) {
  const controller = new AbortController()
  let pending = false

  async function refresh(force = false) {
    if (pending || controller.signal.aborted) return
    pending = true
    update({ pending: true, error: null })
    try {
      const snapshot = await load(target, force, controller.signal)
      if (!controller.signal.aborted) update({ pending: false, error: null, snapshot })
    } catch (error) {
      if (!controller.signal.aborted) {
        update({ pending: false, error: error instanceof FactsRefreshError ? error.message : FACTS_REFRESH_ERROR })
      }
    } finally {
      pending = false
    }
  }

  queueMicrotask(() => {
    void refresh()
  })
  const timer = setInterval(() => {
    void refresh()
  }, FACTS_REFRESH_MS)
  return {
    refresh: () => {
      void refresh(true)
    },
    dispose: () => {
      controller.abort()
      clearInterval(timer)
    },
  }
}
