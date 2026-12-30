// Which changes on a computer are worth an alert. No Nitro imports: the smoke runs it under Bun.
import type { PendingPermission } from '../../../lib/permissions'

export type Running = ReadonlyMap<string, readonly Pick<PendingPermission, 'id'>[]>
export type Alert = { key: string; kind: 'needs' | 'finished' }

/** Compares two known states. The first state after opening the app is no news, so it has no `before`. */
export function newAlerts(before: Running | null, now: Running, wanted: 'off' | 'needs' | 'all'): Alert[] {
  if (!before || wanted === 'off') return []
  const alerts: Alert[] = []
  for (const [key, asks] of now) {
    const known = new Set(before.get(key)?.map((ask) => ask.id))
    if (asks.some((ask) => !known.has(ask.id))) alerts.push({ key, kind: 'needs' })
  }
  if (wanted === 'all') for (const key of before.keys()) if (!now.has(key)) alerts.push({ key, kind: 'finished' })
  return alerts
}

export type Place = 'sessions' | 'activity' | 'pulls' | 'usage' | 'new'
/** Siri opens parts of the app by the same way as alerts: `go:usage`, `search:login page`. See ios/NitroUI/Siri/AppPlaces.swift. */
export function readPlace(id: string): { place: Place; search?: string } | null {
  if (id.startsWith('search:')) return { place: 'sessions', search: id.slice(7).trim() }
  const place = id.startsWith('go:') ? id.slice(3) : ''
  return ['sessions', 'activity', 'pulls', 'usage', 'new'].includes(place) ? { place: place as Place } : null
}

/** An alert's id names its computer and session, so a tap can find both. */
export const alertId = (machine: string, key: string) => JSON.stringify([machine, key])
export function readAlertId(id: string): { machine: string; key: string } | null {
  try {
    const [machine, key] = JSON.parse(id) as unknown[]
    return typeof machine === 'string' && typeof key === 'string' ? { machine, key } : null
  } catch {
    return null
  }
}
