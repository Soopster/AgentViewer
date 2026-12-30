import { useCallback, useEffect, useRef, useState } from 'react'
import type { FactsTarget, LoadFacts } from '../../lib/didYouKnow/model'
import { watchFacts, type FactsUpdate } from './refresh'

export function useFacts({ provider, providerInstanceId, sessionId }: FactsTarget, load: LoadFacts) {
  const [state, setState] = useState<FactsUpdate>({ pending: true, error: null })
  const running = useRef<ReturnType<typeof watchFacts> | null>(null)
  useEffect(() => {
    const watcher = watchFacts({ provider, providerInstanceId, sessionId }, load, (next) => {
      setState((previous) => ({ ...previous, ...next }))
    })
    running.current = watcher
    return () => {
      running.current = null
      watcher.dispose()
    }
  }, [provider, providerInstanceId, sessionId, load])
  const refresh = useCallback(() => running.current?.refresh(), [])
  return { ...state, refresh }
}
