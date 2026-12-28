import { AppPlatform } from 'app-appplatform'
import { Platform } from 'nitro-ui-core'
import { createClient, type Client, type Fetch } from '../api/client'
import { pair, type Machine } from '../api/pairing'
import { createStore } from './store'

const KEY = 'machines.v1'
const platform = new AppPlatform()
export const nativeFetch = globalThis.fetch as unknown as Fetch

export type Machines = {
  list: Machine[]
  active: string | null
  /** The store could not be read. Shown, because an empty list would look like nothing was ever paired. */
  problem?: string
}

function load(): Machines {
  try {
    const stored = platform.getSecureItem(KEY)
    if (!stored) return { list: [], active: null }
    const { list, active } = JSON.parse(stored) as Machines
    return { list, active: list.some(machine => machine.id === active) ? active : list[0]?.id ?? null }
  } catch (error) {
    return { list: [], active: null, problem: `Saved computers could not be read. ${error instanceof Error ? error.message : ''}`.trim() }
  }
}

export const machines = createStore<Machines>(load())

function save(next: Machines) {
  platform.setSecureItem(KEY, JSON.stringify({ list: next.list, active: next.active }))
  machines.set(next)
}

export async function addMachine(link: string): Promise<Machine> {
  const machine = await pair(nativeFetch, link, Platform.OS === 'ios' ? 'Brumby (iPhone)' : 'Brumby (Android)')
  save({ list: [...machines.get().list.filter(held => held.id !== machine.id), machine], active: machine.id })
  return machine
}

export function selectMachine(id: string) {
  save({ list: machines.get().list, active: id })
}

/** Forgets the credential here. The computer still lists the phone until it is revoked there. */
export function removeMachine(id: string) {
  const { list, active } = machines.get()
  const rest = list.filter(machine => machine.id !== id)
  save({ list: rest, active: active === id ? rest[0]?.id ?? null : active })
}

export function activeMachine(state: Machines): Machine | null {
  return state.list.find(machine => machine.id === state.active) ?? null
}

const clients = new WeakMap<Machine, Client>()
export function clientFor(machine: Machine): Client {
  let client = clients.get(machine)
  if (!client) clients.set(machine, client = createClient(machine, nativeFetch))
  return client
}

/** A pairing link opened from the camera or another app, waiting for the person to accept it. */
export const offeredLink = createStore<string | null>(null)
platform.setOpenURLListener(url => { if (/^brumby:\/\/pair\b/i.test(url)) offeredLink.set(url) })
