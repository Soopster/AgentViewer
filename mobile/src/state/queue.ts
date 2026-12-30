import type { SendAttachment, Session } from '../../../lib/types'
import { requestId, sendTurn, sessionKey, type ModelChoice } from '../api/session'
import { activity } from './activity'
import { clientFor, machines } from './machines'
import { platform } from './phone'
import { createStore } from './store'

export type Waiting = {
  id: string
  machine: string
  session: Session
  message: string
  attachments: SendAttachment[]
  choice: ModelChoice
  /** Why it is held. A held message is only sent when the person says so. */
  held?: string
}

const KEY = 'queue.v1'

function load(): Waiting[] {
  try {
    return (JSON.parse(platform.getSecureItem(KEY) ?? '[]') as Array<Waiting & { photos?: number }>).map(({ photos, ...item }) => ({
      ...item,
      attachments: [],
      ...(photos ? { held: 'Its photos were lost when Brumby closed.' } : {}),
    }))
  } catch {
    return []
  }
}

/** Messages waiting on this phone for a session's turn to end. The text survives the app closing; photos do not. */
export const queue = createStore<readonly Waiting[]>(load())

function set(next: readonly Waiting[]) {
  queue.set(next)
  platform.setSecureItem(KEY, JSON.stringify(next.map(({ attachments, ...item }) => ({ ...item, photos: attachments.length }))))
}

const belongs = (item: Waiting, machine: string, key: string) => item.machine === machine && sessionKey(item.session) === key

export function addToQueue(machine: string, session: Session, message: string, attachments: SendAttachment[], choice: ModelChoice) {
  set([...queue.get(), { id: requestId(), machine, session, message, attachments, choice }])
  sendWaiting()
}
export function removeFromQueue(id: string) {
  set(queue.get().filter((item) => item.id !== id))
}
export function release(id: string) {
  set(
    queue.get().map((item) => {
      if (item.id !== id) return item
      const { held: _, ...rest } = item
      return rest
    }),
  )
  sendWaiting()
}
export function hold(machine: string, session: Session, held: string) {
  const key = sessionKey(session)
  if (queue.get().some((item) => belongs(item, machine, key))) set(queue.get().map((item) => (belongs(item, machine, key) ? { ...item, held } : item)))
}

/** Sessions being sent to now: `running` takes a moment to say so. */
const busy = new Set<string>()

function sendWaiting() {
  const { machine: id, connection, running } = activity.get()
  const machine = machines.get().list.find((held) => held.id === id)
  if (!machine || machine.scope !== 'full' || connection !== 'live' || !running) return
  const seen = new Set<string>()
  for (const item of queue.get()) {
    const key = sessionKey(item.session)
    if (item.machine !== machine.id || seen.has(key)) continue
    seen.add(key)
    const slot = `${machine.id} ${key}`
    if (item.held || running.has(key) || busy.has(slot)) continue
    busy.add(slot)
    let accepted = false
    sendTurn(clientFor(machine), item.session, item.message, {
      signal: new AbortController().signal,
      attachments: item.attachments,
      choice: item.choice,
      onAccepted: () => {
        accepted = true
        removeFromQueue(item.id)
      },
      onSession: () => {},
    })
      .catch((reason: unknown) => {
        const message = reason instanceof Error ? reason.message : String(reason)
        if (accepted) hold(machine.id, item.session, `The turn before it failed. ${message}`)
        else set(queue.get().map((held) => (held.id === item.id ? { ...held, held: message } : held)))
      })
      .finally(() => {
        busy.delete(slot)
        sendWaiting()
      })
  }
}

export function startQueue(): () => void {
  return activity.subscribe(sendWaiting)
}
