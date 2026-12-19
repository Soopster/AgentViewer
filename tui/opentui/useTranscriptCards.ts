import { subscribeBlockParsers } from '../../lib/blockRegistry'
import type { TranscriptRange } from './threadingWorkerClient'
import { useEffect, useState } from 'react'
import type { Session } from '../../lib/types'
import type { TuiTranscriptCard } from '../format'
import type { TuiDensity } from '../theme'
import { attachedTranscriptCardsForVariant, formatTranscriptCardsAsync, getTranscriptCardsSync } from './sessionDetailWorkerClient'
import { preserveArrayIdentity } from './splitPaneState'
import { sessionIdentityKey } from './sessionIdentity'
import { sessionTranscriptUpdatedAt } from './sessionRefreshPolicy'
import { useStableEvent } from './useStableEvent'
import { useTranscriptSessionLoader } from './useTranscriptSessionLoader'
import { useWindowVisible } from './windowActivity'

let nextGeneration = 0

/** A window owns its presentation; the loader owns shared payloads and reads.
 * Late formatting completions cannot publish into a newer variant or a hidden
 * window. Cached card arrays retain their identity on unchanged publications. */
export function useTranscriptCards({ session, density, showToolCalls, active, focused, shouldYield, pageSize }: {
  session: Session; density: TuiDensity; showToolCalls: boolean
  pageSize?: number
  active: boolean; focused: boolean; shouldYield: () => boolean
}) {
  const loader = useTranscriptSessionLoader()
  const visible = useWindowVisible()
  const key = sessionIdentityKey(session)
  const current = useStableEvent(() => ({ session, active, focused }))
  const owner = JSON.stringify([key, density, showToolCalls])
  const revision = sessionTranscriptUpdatedAt(session)
  const paged = pageSize && !active && !focused && revision !== undefined ? pageSize : 0
  const [generation, setGeneration] = useState(0)
  const request = paged ? JSON.stringify([owner, revision, generation, paged]) : null
  const [failed, setFailed] = useState<string | null>(null)
  const useRange = request !== null && request !== failed
  const cachedCards = () => {
    if (useRange) return null
    const detail = loader.peek(session, density, showToolCalls)?.detail
    return detail ? attachedTranscriptCardsForVariant(detail, density, showToolCalls)
      ?? getTranscriptCardsSync(session, detail.threadedMessages, density, showToolCalls) : null
  }
  type State = { range?: TranscriptRange; owner: string; cards: TuiTranscriptCard[]; status: 'loading' | 'ready' | 'error'; error: string | null }
  const initial = (): State => { const cards = cachedCards(); return { owner, cards: cards ?? [], status: cards ? 'ready' : 'loading', error: null } }
  const [state, setState] = useState<State>(initial)
  useEffect(() => {
    if (!visible) {
      setState(previous => previous.range ? { owner, cards: [], status: 'loading', error: null } : previous)
      return
    }
    if (!useRange || revision === undefined) return
    const controller = new AbortController()
    const refresh = () => { controller.abort(); setGeneration(++nextGeneration) }
    const unsubscribe = loader.onInvalidate(target => { if (target === key) refresh() })
    const unsubscribeParsers = subscribeBlockParsers(refresh)
    void import('./threadingWorkerClient').then(({ readTranscriptRange }) =>
      readTranscriptRange({ session, density, showToolCalls, revision, count: paged, generation }, controller.signal)
    ).then(range => {
      if (!controller.signal.aborted) setState({ owner, range, cards: range.cards, status: 'ready', error: null })
    }).catch(() => { if (!controller.signal.aborted) setFailed(request) })
    return () => { controller.abort(); unsubscribe(); unsubscribeParsers() }
  }, [visible, useRange, request, loader, owner])
  useEffect(() => {
    if (!visible || useRange) return
    let cancelled = false
    let version = 0
    if (!loader.peek(session, density, showToolCalls)) setState(previous => previous.owner === owner && previous.range
      ? previous : { owner, cards: [], status: 'loading', error: null })
    const release = loader.observe({
      session, density, tools: showToolCalls,
      revision: () => sessionTranscriptUpdatedAt(current().session),
      active: () => current().active,
      priority: () => current().focused ? 0 : 1,
      shouldYield,
      onDetail: detail => {
        const request = ++version
        const accept = (next: TuiTranscriptCard[]) => {
          if (cancelled || request !== version) return
          setState(previous => {
            const cards = previous.owner === owner ? preserveArrayIdentity(previous.cards, next) : next
            return !previous.range && previous.owner === owner && previous.cards === cards && previous.status === 'ready' && previous.error === null
              ? previous : { owner, cards, status: 'ready', error: null }
          })
        }
        const cached = attachedTranscriptCardsForVariant(detail, density, showToolCalls)
          ?? getTranscriptCardsSync(session, detail.threadedMessages, density, showToolCalls)
        if (cached) accept(cached)
        else void formatTranscriptCardsAsync(session, detail.threadedMessages, density, showToolCalls).then(accept).catch(reason => {
          if (!cancelled && request === version) setState(previous => ({ ...previous, owner, status: 'error', error: String(reason) }))
        })
      },
      onError: reason => {
        if (!cancelled) setState(previous => ({ ...previous, owner, status: 'error', error: reason instanceof Error ? reason.message : 'Failed to load transcript' }))
      },
    })
    return () => { cancelled = true; release() }
  }, [visible, useRange, owner, density, showToolCalls, loader, shouldYield, current])
  return { ...(state.owner === owner ? state : initial()), detail: useRange ? null : loader.peek(session, density, showToolCalls)?.detail ?? null }
}
