import { Appearance } from 'nitro-ui-renderer'
import { readSettings, type Settings } from '../api/settings'
import { platform } from './phone'
import { createStore, useStore } from './store'

const KEY = 'settings.v1'

function load(): Settings {
  try {
    return readSettings(platform.getSecureItem(KEY))
  } catch {
    return readSettings(undefined)
  }
}

export const settings = createStore<Settings>(load())
export const useSettings = () => useStore(settings)

export function changeSettings(change: Partial<Settings>) {
  const next = { ...settings.get(), ...change }
  settings.set(next)
  if (change.scheme) Appearance.setColorScheme(change.scheme)
  platform.setSecureItem(KEY, JSON.stringify(next))
}

/** The choice of light or dark lasts only as long as the app runs, so it is made again at each start. */
export function applyScheme() {
  const { scheme } = settings.get()
  if (scheme !== 'auto') Appearance.setColorScheme(scheme)
}
