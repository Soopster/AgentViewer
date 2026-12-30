'use client'
// Places shell rows offer to things drawn elsewhere, so they take their
// own room instead of floating over it or stacking as another bar. `tools` is
// where the reader's controls go while a top-bar widget is the header; `status`
// is for the top-center widgets, offered by whichever header is showing. The
// composer offers its own slot when its chat footer is visible, and `corner`, a
// row of its own, so corner widgets never sit on its buttons.
import { useSyncExternalStore } from 'react'

export type HeaderSlotName = 'tools' | 'status' | 'composer-status' | 'corner'

// Every element on offer, newest last. Two can be mounted for a moment while one
// header takes over from another, so each only ever withdraws its own.
const slots: Record<HeaderSlotName, HTMLElement[]> = { tools: [], status: [], 'composer-status': [], corner: [] }
const listeners = new Set<() => void>()

const changed = () => {
  for (const listener of listeners) listener()
}

/** A ref callback; React 19 runs the returned cleanup when that element leaves. */
function offer(name: HeaderSlotName) {
  return (element: HTMLElement | null) => {
    if (!element) return
    slots[name] = [...slots[name], element]
    changed()
    return () => {
      slots[name] = slots[name].filter((other) => other !== element)
      changed()
    }
  }
}

// Stable callbacks: a new ref function would detach and reattach on every render.
export const setHeaderToolsSlot = offer('tools')
export const setHeaderStatusSlot = offer('status')
export const setComposerStatusSlot = offer('composer-status')
export const setCornerSlot = offer('corner')

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useHeaderSlot(name: HeaderSlotName): HTMLElement | null {
  return useSyncExternalStore(
    subscribe,
    () => slots[name].at(-1) ?? null,
    () => null,
  )
}
