import { activeMachine, machines } from './machines'
import { phone } from './phone'
import { sessionList } from './activity'
import { settings } from './settings'

/** Bringing the index up to date reads the whole list again. */
const EVERY_MS = 10 * 60_000

/** Keeps Spotlight to the sessions of the computer in use, and empty while the setting is off or no computer is paired. */
export function startDiscovery(): () => void {
  if (!phone) return () => {}
  const services = phone
  let shown: string | null = null
  let at = 0
  const sync = () => {
    const machine = settings.get().discoverable ? (activeMachine(machines.get())?.id ?? '') : ''
    if (machine === shown && (!machine || Date.now() - at < EVERY_MS)) return
    shown = machine
    at = Date.now()
    services.setDiscoverable(machine !== '')
  }
  sync()
  const stops = [settings.subscribe(sync), machines.subscribe(sync), sessionList.subscribe(sync)]
  return () => {
    for (const stop of stops) stop()
  }
}
