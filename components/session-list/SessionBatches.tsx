'use client'

import { useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SidebarRowsContext } from './contexts'

export const SESSION_WINDOW_THRESHOLD = 80
const BATCH_SIZE = 20
const observers = new WeakMap<
  Element,
  {
    observer: IntersectionObserver
    callbacks: Map<Element, (entry: IntersectionObserverEntry) => void>
  }
>()

// Share one observer per scroll container, including the collapsed sidebar popover.
function observeBatch(root: Element, node: Element, callback: (entry: IntersectionObserverEntry) => void) {
  let pool = observers.get(root)
  if (!pool) {
    const callbacks = new Map<Element, (entry: IntersectionObserverEntry) => void>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) callbacks.get(entry.target)?.(entry)
      },
      { root, rootMargin: '1000px 0px' },
    )
    pool = { observer, callbacks }
    observers.set(root, pool)
  }
  const { observer, callbacks } = pool
  callbacks.set(node, callback)
  observer.observe(node)
  return () => {
    observer.unobserve(node)
    callbacks.delete(node)
    if (!callbacks.size) {
      observer.disconnect()
      observers.delete(root)
    }
  }
}

function Batch({ estimate, reveal, children }: { estimate: number; reveal: boolean; children: () => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [measured, setMeasured] = useState<{ estimate: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const node = ref.current
    const root = node?.closest('[data-slot="sidebar-content"], [data-session-popover]')
    if (!node || !root || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    return observeBatch(root, node, (entry) => {
      if (entry.isIntersecting) {
        setVisible(true)
        return
      }
      // Preserve in-progress edits, keyboard focus and expanded subagents.
      if (node.contains(document.activeElement) || node.querySelector('[data-expanded-session], input')) return
      if (node.childElementCount && entry.boundingClientRect.height > 0) {
        setMeasured({ estimate, height: entry.boundingClientRect.height })
      }
      setVisible(false)
    })
  }, [estimate])
  const mounted = visible || reveal
  const height = measured?.estimate === estimate ? measured.height : estimate
  return (
    <div ref={ref} style={mounted ? undefined : { height }}>
      {mounted && children()}
    </div>
  )
}

export function SessionBatches<T>({
  items,
  sessionKey,
  revealKey,
  children,
}: {
  items: readonly T[]
  // Time sort interleaves project headings, which have no session key.
  sessionKey: (item: T) => string | null
  revealKey?: string | null
  children: (item: T) => ReactNode
}) {
  const { compact, windowRows, renameKey } = useContext(SidebarRowsContext)
  const windowed = windowRows || items.length > SESSION_WINDOW_THRESHOLD
  // Selection and hover change the row renderer. Keep the batch geometry
  // independent, and only allocate slices for mounted batches.
  const batches = useMemo(() => {
    if (!windowed) return null
    const result = []
    for (let start = 0; start < items.length; start += BATCH_SIZE) {
      const end = Math.min(items.length, start + BATCH_SIZE)
      let estimate = 0
      let reveal = false
      for (let index = start; index < end; index++) {
        const key = sessionKey(items[index]!)
        estimate += key === null ? 32 : compact ? 27 : 71
        if (key !== null && (key === revealKey || key === renameKey)) reveal = true
      }
      result.push({ start, end, estimate, reveal })
    }
    return result
  }, [windowed, items, sessionKey, compact, revealKey, renameKey])
  if (!batches) return items.map(children)
  return batches.map(({ start, end, estimate, reveal }) => (
    <Batch key={start} estimate={estimate} reveal={reveal}>
      {() => items.slice(start, end).map(children)}
    </Batch>
  ))
}
