import { extractPendingPermissions, type PendingPermission } from '../../../lib/permissions'
import type { RunningSessionRef, Session } from '../../../lib/types'
import { keepStream, type Connection } from '../api/liveStream'
import type { Machine } from '../api/pairing'
import { same } from '../api/same'
import { sessionKey } from '../api/session'
import { phone } from './phone'
import { clientFor, machines, activeMachine } from './machines'
import { createStore } from './store'

export type Activity = {
  machine: string | null
  connection: Connection
  error?: string
  /** Sessions with a turn running, and what each is waiting to be told. Null until the computer has said. */
  running: ReadonlyMap<string, readonly PendingPermission[]> | null
}

export type SessionList = { machine: string | null; sessions: Session[] | null; loading: boolean; error?: string }

export const activity = createStore<Activity>({ machine: null, connection: 'connecting', running: null })
export const sessionList = createStore<SessionList>({ machine: null, sessions: null, loading: false })

/** The part of lib/sessionActivity.ts's ViewRuntimeActivity read here. Importing its type would type-check the server. */
type RuntimeFrame = { running: Array<RunningSessionRef & { pendingPrompts: Record<string, unknown>[]; pendingPermissions: Record<string, unknown>[] }> }

const REFRESH_MS = 30_000

export async function refreshSessions(): Promise<void> {
  const machine = activeMachine(machines.get())
  if (!machine) return
  const held = sessionList.get()
  const sessions = held.machine === machine.id ? held.sessions : null
  sessionList.set({ machine: machine.id, sessions, loading: true })
  try {
    const answer = await clientFor(machine).json<{ sessions: Session[] }>('/api/sessions?provider=all&limit=200')
    if (activeMachine(machines.get()) !== machine) return
    // One that has not changed is kept, so nothing that shows it is drawn again.
    const before = new Map(sessions?.map((session) => [sessionKey(session), session]))
    const next = answer.sessions.map((session) => {
      const old = before.get(sessionKey(session))
      return old && same(old, session) ? old : session
    })
    const unchanged = sessions?.length === next.length && next.every((session, at) => session === sessions[at])
    sessionList.set({ machine: machine.id, sessions: unchanged ? sessions : next, loading: false })
  } catch (error) {
    if (activeMachine(machines.get()) !== machine) return
    sessionList.set({ machine: machine.id, sessions, loading: false, error: error instanceof Error ? error.message : String(error) })
  }
}

function follow(machine: Machine): () => void {
  activity.set({ machine: machine.id, connection: 'connecting', running: null })
  let runningKeys = ''
  let shown = ''
  /** What the widgets were last asked to look at. */
  let told: string | null = null
  const stop = keepStream({
    client: clientFor(machine),
    path: () => '/api/sessions/running?stream=1',
    // The computer speaks at least every five seconds.
    stallMs: 20_000,
    onConnection: (connection, error) => {
      const held = activity.get()
      if (held.connection === connection && held.error === error) return
      // What was running before the connection went is no longer known.
      activity.set({ machine: machine.id, connection, running: connection === 'live' ? held.running : null, ...(error ? { error } : {}) })
    },
    onFrame: ({ event, data }) => {
      if (event !== 'runtime') return
      const refs = (data as RuntimeFrame).running
      // The computer repeats itself every few seconds. Saying it again would draw every screen again.
      const said = JSON.stringify(refs)
      if (said === shown && activity.get().running) return
      shown = said
      const running = new Map<string, readonly PendingPermission[]>()
      for (const ref of refs) {
        running.set(sessionKey(ref), extractPendingPermissions([...ref.pendingPrompts, ...ref.pendingPermissions], ref))
      }
      activity.set({ machine: machine.id, connection: 'live', running })
      const keys = [...running.keys()].sort().join()
      if (keys !== runningKeys) {
        runningKeys = keys
        void refreshSessions()
      }
      const waits = [...running]
        .map(([key, asks]) => `${key}${asks.length > 0}`)
        .sort()
        .join()
      if (waits !== told) {
        told = waits
        phone?.refreshWidgets()
      }
    },
  })
  const timer = setInterval(() => {
    void refreshSessions()
  }, REFRESH_MS)
  void refreshSessions()
  return () => {
    stop()
    clearInterval(timer)
  }
}

let following: { machine: Machine; stop: () => void } | null = null
function sync() {
  const machine = activeMachine(machines.get())
  if (following?.machine === machine) return
  following?.stop()
  following = machine ? { machine, stop: follow(machine) } : null
  if (!machine) {
    activity.set({ machine: null, connection: 'connecting', running: null })
    sessionList.set({ machine: null, sessions: null, loading: false })
  }
}

/** Called once by the app. */
export function startActivity(): () => void {
  const unsubscribe = machines.subscribe(sync)
  sync()
  return () => {
    unsubscribe()
    following?.stop()
    following = null
  }
}
