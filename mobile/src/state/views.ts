import { useEffect, useMemo } from 'react'
import { chosenView, NO_VIEWS, readViews, viewChoices, type SavedViews, type ViewChoice } from '../api/look'
import type { Machine } from '../api/pairing'
import { clientFor, machines } from './machines'
import { platform } from './phone'
import { useSettings } from './settings'
import { createStore, useStore } from './store'

const KEY = 'views.v1'
type Held = Record<string, SavedViews>

/** Kept between starts, so a conversation opens in the person's own view before the computer answers. */
function load(): Held {
  try {
    return Object.fromEntries(
      Object.entries(JSON.parse(platform.getSecureItem(KEY) ?? '{}') as Record<string, unknown>).map(([id, views]) => [id, readViews(views)]),
    )
  } catch {
    return {}
  }
}
const saved = createStore<Held>(load())

async function refresh(machine: Machine) {
  const views = readViews(await clientFor(machine).json<unknown>('/api/views'))
  const held = saved.get()
  if (JSON.stringify(held[machine.id]) === JSON.stringify(views)) return
  const paired = new Set(machines.get().list.map(({ id }) => id))
  const next = Object.fromEntries(Object.entries({ ...held, [machine.id]: views }).filter(([id]) => paired.has(id)))
  saved.set(next)
  platform.setSecureItem(KEY, JSON.stringify(next))
}

export function useViews(machine: Machine): ViewChoice[] {
  const views = useStore(saved)[machine.id] ?? NO_VIEWS
  // A computer that cannot be reached is reported by the screen; the views last read still work.
  useEffect(() => {
    void refresh(machine).catch(() => {})
  }, [machine])
  return useMemo(() => viewChoices(machine.id, views), [machine.id, views])
}

export const useChosenView = (choices: readonly ViewChoice[]): ViewChoice => chosenView(choices, useSettings().view)
