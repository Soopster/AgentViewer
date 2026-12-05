'use client'

import { useSyncExternalStore } from 'react'
import { stripAnsi } from '../../lib/ansiOutput'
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
      if (!request.signal.aborted) publish({ pet, readError: null })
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
function selectedTitle() {
  const title = getSelected()?.title
  if (!title) return undefined
  const visible = stripAnsi(title).split(/<agent_viewer_[\w-]+\b/i, 1)[0]
  return visible.split(/\r\n?|[\n\u2028\u2029]/u)
    .map(line => line.replace(/[\p{Cc}]/gu, ' ').trim())
    .find(Boolean)
}
const selectedRunning = () => getSelected()?.activity === 'running'
const noSession = () => undefined
const notRunning = () => false
export const useSelectedTitle = () => useSyncExternalStore(modAppStore.subscribe, selectedTitle, noSession)
export const useSelectedRunning = () => useSyncExternalStore(modAppStore.subscribe, selectedRunning, notRunning)
