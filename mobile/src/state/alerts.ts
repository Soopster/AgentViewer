import type { Session } from '../../../lib/types'
import { alertId, newAlerts, readAlertId, readPlace, type Running } from '../api/alerts'
import { sessionKey } from '../api/session'
import { sessionTitle } from '../ui/labels'
import { activity, sessionList } from './activity'
import { machines, selectMachine } from './machines'
import { phone } from './phone'
import { settings } from './settings'
import { createStore } from './store'

/** A tapped alert whose session has not been opened yet. */
export const openedAlert = createStore<{ machine: string; key: string } | null>(null)

/** A part of the app Siri was asked for and that has not been opened yet. */
export const openedPlace = createStore<ReturnType<typeof readPlace>>(null)
/** Words Siri was asked to search sessions for. */
export const askedSearch = createStore<string | null>(null)

/** Alerts come from the open connection, so there are none while the phone has the app suspended. */
export function startAlerts(): () => void {
  if (!phone) return () => {}
  const services = phone
  services.setOnNotificationOpened((id) => {
    const place = readPlace(id)
    if (place) {
      openedPlace.set(place)
      return
    }
    const opened = readAlertId(id)
    if (!opened || !machines.get().list.some((machine) => machine.id === opened.machine)) return
    if (machines.get().active !== opened.machine) selectMachine(opened.machine)
    openedAlert.set(opened)
  })
  let machine: string | null = null
  let before: Running | null = null
  return activity.subscribe(() => {
    const now = activity.get()
    if (now.machine !== machine) {
      machine = now.machine
      before = null
    }
    // Unknown while the connection is down. What was known before it is compared afterwards.
    if (!machine || !now.running) return
    for (const { key, kind } of newAlerts(before, now.running, settings.get().alerts)) {
      const session = sessionList.get().sessions?.find((held) => sessionKey(held) === key)
      services.notify(alertId(machine, key), kind === 'needs' ? 'Needs you' : 'Finished', session ? sessionTitle(session) : 'A session on your computer', kind)
    }
    before = now.running
  })
}

let quiet = ''
/** The session on screen needs no alert. */
export function quietWhileOpen(machine: string, key: string): () => void {
  const id = alertId(machine, key)
  quiet = id
  phone?.setQuietNotification(id)
  return () => {
    // The next conversation may have opened before this one closed.
    if (quiet !== id) return
    quiet = ''
    phone?.setQuietNotification('')
  }
}

export function findSession(key: string): Session | undefined {
  return sessionList.get().sessions?.find((session) => sessionKey(session) === key)
}
