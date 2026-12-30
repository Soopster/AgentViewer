import { threadDocument } from './threadDocument'
import { subscribeBlockParsers } from '../../lib/blockRegistry'
import type { ScrollbackView } from './scrollbackDocument'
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
export function useTranscriptCards({
  session,
  density,
  showToolCalls,
  active,
  focused,
  shouldYield,
  pageSize,
  scrollback,
  offset,
}: {
  session: Session
  density: TuiDensity
  showToolCalls: boolean
  pageSize?: number | 'all'
  scrollback?: ScrollbackView
  offset?: number
  active: boolean
  focused: boolean
  shouldYield: () => boolean
}) {
  const loader = useTranscriptSessionLoader()
  const visible = useWindowVisible()
  const key = sessionIdentityKey(session)
  const current = useStableEvent(() => ({ session, active, focused }))
  const owner = JSON.stringify([key, density, showToolCalls])
  const revision = sessionTranscriptUpdatedAt(session)
  const paged = loader.readRange && pageSize && !active && !focused && revision !== undefined ? pageSize : undefined
  const [generation, setGeneration] = useState(0)
  const request = paged ? JSON.stringify([owner, revision, generation, paged, scrollback, offset]) : null
  const [failed, setFailed] = useState<string | null>(null)
  const useRange = request !== null && request !== failed
  const cachedCards = () => {
    if (!visible || useRange) return null
    const detail = loader.peek(session, density, showToolCalls)?.detail
    return detail
      ? (attachedTranscriptCardsForVariant(detail, density, showToolCalls) ?? getTranscriptCardsSync(session, threadDocument(detail), density, showToolCalls))
      : null
  }
  type State = { range?: TranscriptRange; owner: string; cards: TuiTranscriptCard[]; status: 'loading' | 'ready' | 'error'; error: string | null }
  const initial = (): State => {
    const cards = cachedCards()
    return { owner, cards: cards ?? [], status: cards ? 'ready' : 'loading', error: null }
  }
  const [state, setState] = useState<State>(initial)
  useEffect(() => {
    if (!visible) {
      // An observer release alone leaves the entire last delivery in React.
      setState({ owner, cards: [], status: 'loading', error: null })
      return
    }
    const readRange = loader.readRange
    if (!useRange || !readRange || !paged || revision === undefined) return
    const controller = new AbortController()
    const refresh = () => {
      controller.abort()
      setGeneration(++nextGeneration)
    }
    const unsubscribe = loader.onInvalidate((target) => {
      if (target === key) refresh()
    })
    const unsubscribeParsers = subscribeBlockParsers(refresh)
    // On demotion reuse an exact foreground delivery without retaining its
    // source lease. The loader can evict the detail while the cards stay visible.
    const cached = paged === 'all' ? loader.peek(session, density, showToolCalls) : undefined
    const cards = cached?.revision === revision ? attachedTranscriptCardsForVariant(cached.detail, density, showToolCalls) : null
    let retry: ReturnType<typeof setTimeout> | undefined
    const known = scrollback && state.owner === owner ? state.range?.directory : undefined
    const load = () => {
      if (controller.signal.aborted) return
      if (shouldYield()) {
        retry = setTimeout(load, 100)
        return
      }
      void readRange({ session, density, showToolCalls, revision, count: paged, generation, scrollback, offset, knownDirectory: known?.id }, controller.signal)
        .then((range) => {
          // Older adapters may return a complete, unprojected display.
          const complete = !range.directoryId && !range.start && range.cards.length === range.cardCount
          if (scrollback && !range.directory && !complete) {
            if (!known || known.id !== range.directoryId) throw new Error('Missing Scrollback index')
            range = { ...range, directory: known }
          }
          if (!controller.signal.aborted) setState({ owner, range, cards: range.cards, status: 'ready', error: null })
        })
        .catch(() => {
          if (!controller.signal.aborted) setFailed(request)
        })
    }
    if (cards) setState({ owner, cards, status: 'ready', error: null })
    else load()
    return () => {
      clearTimeout(retry)
      controller.abort()
      unsubscribe()
      unsubscribeParsers()
    }
  }, [visible, useRange, request, loader, owner, shouldYield])
  useEffect(() => {
    if (!visible || useRange) return
    let cancelled = false
    let version = 0
    if (!loader.peek(session, density, showToolCalls))
      setState((previous) =>
        previous.owner === owner && (previous.range || previous.cards.length) ? previous : { owner, cards: [], status: 'loading', error: null },
      )
    const release = loader.observe({
      session,
      density,
      tools: showToolCalls,
      revision: () => sessionTranscriptUpdatedAt(current().session),
      active: () => current().active,
      priority: () => (current().focused ? 0 : 1),
      shouldYield,
      onDetail: (detail) => {
        const request = ++version
        const accept = (next: TuiTranscriptCard[]) => {
          if (cancelled || request !== version) return
          setState((previous) => {
            const cards = previous.owner === owner ? preserveArrayIdentity(previous.cards, next) : next
            return !previous.range && previous.owner === owner && previous.cards === cards && previous.status === 'ready' && previous.error === null
              ? previous
              : { owner, cards, status: 'ready', error: null }
          })
        }
        const cached =
          attachedTranscriptCardsForVariant(detail, density, showToolCalls) ?? getTranscriptCardsSync(session, threadDocument(detail), density, showToolCalls)
        if (cached) accept(cached)
        else
          void formatTranscriptCardsAsync(session, detail.threadedMessages, density, showToolCalls)
            .then(accept)
            .catch((reason) => {
              if (!cancelled && request === version) setState((previous) => ({ ...previous, owner, status: 'error', error: String(reason) }))
            })
      },
      onError: (reason) => {
        if (!cancelled)
          setState((previous) => ({ ...previous, owner, status: 'error', error: reason instanceof Error ? reason.message : 'Failed to load transcript' }))
      },
    })
    return () => {
      cancelled = true
      release()
    }
  }, [visible, useRange, owner, density, showToolCalls, loader, shouldYield, current])
  return {
    ...(state.owner === owner ? state : initial()),
    detail: !visible || useRange ? null : (loader.peek(session, density, showToolCalls)?.detail ?? null),
  }
}
