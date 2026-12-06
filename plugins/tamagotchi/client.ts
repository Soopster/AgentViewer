'use client'

import { useSyncExternalStore } from 'react'
import { sessionDisplayTitle } from '../../lib/sessionDisplayTitle'
import { modAppStore } from '../../lib/plugins/modApp'
import type { CareAction, PetService, PetSnapshot } from '../../lib/tamagotchi/model'

export type CompanionTab = 'care' | 'profile' | 'check-in'

type State = {
  pet: PetSnapshot | undefined
  now: number
  pending: boolean
  readError: string | null
  actionError: string | null
}
const initial: State = { pet: undefined, now: 0, pending: false, readError: null, actionError: null }
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error)

export function createPetClient(service: PetService) {
  let state = initial
  let read: AbortController | undefined
  let action: AbortController | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  const listeners = new Set<() => void>()

  function publish(change: Partial<State>) {
    state = { ...state, ...change, now: Date.now() }
    for (const listener of listeners) listener()
  }

  async function refresh() {
    if (read || action) return
    const request = new AbortController()
    read = request
    try {
      const pet = await service.read(request.signal)
      // An unchanged pet only needs repainting often enough for its clock to move.
      if (!request.signal.aborted && (state.readError || Date.now() - state.now >= 30_000 || JSON.stringify(pet) !== JSON.stringify(state.pet))) publish({ pet, readError: null })
    } catch (error) {
      if (!request.signal.aborted) publish({ readError: errorMessage(error) })
    } finally {
      if (read === request) read = undefined
    }
  }

  async function act(care: CareAction) {
    if (action || !listeners.size) return
    read?.abort()
    read = undefined
    const request = new AbortController()
    action = request
    publish({ pending: true, actionError: null })
    try {
      const pet = await service.act(care, request.signal)
      if (!request.signal.aborted) publish({ pet, readError: null })
    } catch (error) {
      if (!request.signal.aborted) publish({ actionError: errorMessage(error) })
    } finally {
      if (action === request) {
        action = undefined
        publish({ pending: false })
      }
    }
  }

  function subscribe(listener: () => void) {
    listeners.add(listener)
    if (listeners.size === 1) {
      void refresh()
      timer = setInterval(() => { void refresh() }, 5_000)
    }
    return () => {
      listeners.delete(listener)
      if (listeners.size) return
      clearInterval(timer)
      read?.abort()
      action?.abort()
      read = undefined
      action = undefined
      state = initial
    }
  }

  const getSnapshot = () => state
  return { act, usePet: () => useSyncExternalStore(subscribe, getSnapshot, () => initial) }
}

function getSelected() {
  const { sessions, selectedKey } = modAppStore.getSnapshot()
  return sessions.find(session => session.key === selectedKey)
}
const selectedTitle = () => sessionDisplayTitle(getSelected()?.title)
const selectedRunning = () => getSelected()?.activity === 'running'
const noSession = () => undefined
const notRunning = () => false
export const useSelectedTitle = () => useSyncExternalStore(modAppStore.subscribe, selectedTitle, noSession)
export const useSelectedRunning = () => useSyncExternalStore(modAppStore.subscribe, selectedRunning, notRunning)
