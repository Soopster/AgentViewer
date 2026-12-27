// Pairing endpoints must terminate HTTPS before reaching the local listener.
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'

export type EndpointKind = 'loopback' | 'lan' | 'private' | 'tunnel'

export interface AdvertisedEndpoint {
  /** Stable within a run; used as the UI's selection key. */
  id: string
  kind: EndpointKind
  /** Host portion of the URL — an IP literal, or a DNS name for tunnels. */
  host: string
  /** Interface it was discovered on, or the provider name for add-ons. */
  source: string
  https: boolean
  label: string
}

const ENDPOINTS_FILE = path.join(/* turbopackIgnore: true */ process.cwd(), '.agent-viewer-data', 'remote-endpoints.json')

/** Preference when the user hasn't chosen: the address a phone on the same
 *  Wi-Fi actually reaches, then a tunnel, then anything else, then loopback
 *  (which only ever works for this machine, so it is the last useful answer). */
const KIND_PRIORITY: EndpointKind[] = ['lan', 'tunnel', 'private', 'loopback']

function isKind(value: unknown): value is EndpointKind {
  return value === 'loopback' || value === 'lan' || value === 'private' || value === 'tunnel'
}

interface EndpointPreferences {
  defaultKind: EndpointKind | null
}

// Uncached for the same reason as lib/remoteAuth.ts: Next gives proxy.ts and
// the route handlers separate module instances, so a cached copy in one goes
// stale the moment the other writes.
async function readPreferences(): Promise<EndpointPreferences> {
  try {
    const parsed = JSON.parse(await readFile(ENDPOINTS_FILE, 'utf8')) as Record<string, unknown>
    return { defaultKind: isKind(parsed.defaultKind) ? parsed.defaultKind : null }
  } catch {
    return { defaultKind: null }
  }
}

/** Records which *kind* of endpoint to prefer. Passing null clears it. */
export async function setPreferredEndpointKind(kind: EndpointKind | null): Promise<void> {
  // Same write discipline as the auth state next door: owner-only, and
  // atomic so a torn write cannot leave unparseable JSON behind.
  await mkdir(path.dirname(ENDPOINTS_FILE), { recursive: true, mode: 0o700 })
  const temporary = `${ENDPOINTS_FILE}.${process.pid}.tmp`
  try {
    await writeFile(temporary, JSON.stringify({ defaultKind: kind }, null, 2), { encoding: 'utf8', mode: 0o600 })
    await rename(temporary, ENDPOINTS_FILE)
  } catch (error) {
    await unlink(temporary).catch(() => undefined)
    throw error
  }
}

export interface EndpointListing {
  endpoints: AdvertisedEndpoint[]
  /** Id of the endpoint the pairing QR should use; null when none exist. */
  defaultId: string | null
  preferredKind: EndpointKind | null
}

function rank(endpoint: AdvertisedEndpoint, preferred: EndpointKind | null): number {
  if (preferred && endpoint.kind === preferred) return -1
  const index = KIND_PRIORITY.indexOf(endpoint.kind)
  return index === -1 ? KIND_PRIORITY.length : index
}

/** Enumerates every reachable endpoint, newest preference applied.
 *  `extra` is how add-on providers (Tailscale Serve) contribute addresses
 *  without this module knowing anything about them. */
export async function listAdvertisedEndpoints(
  extra: AdvertisedEndpoint[] = [],
): Promise<EndpointListing> {
  const { defaultKind } = await readPreferences()
  const seen = new Set<string>()
  const configured = process.env.AGENT_VIEWER_REMOTE_ORIGIN?.trim()
  const endpoints = [...extra]
  if (configured) {
    const url = new URL(configured)
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('AGENT_VIEWER_REMOTE_ORIGIN must be an HTTPS origin')
    }
    endpoints.unshift({ id: url.origin, host: url.host, https: true, kind: 'tunnel', source: 'proxy', label: 'HTTPS proxy' })
  }
  const secure = endpoints.filter((entry) => {
    if (!entry.https) return false
    if (seen.has(entry.id)) return false
    seen.add(entry.id)
    return true
  })
  secure.sort((left, right) => rank(left, defaultKind) - rank(right, defaultKind))
  return {
    endpoints: secure,
    defaultId: secure[0]?.id ?? null,
    preferredKind: defaultKind,
  }
}

export function endpointUrl(endpoint: AdvertisedEndpoint, port: number | string): string {
  const scheme = endpoint.https ? 'https' : 'http'
  // A Serve-fronted tunnel terminates TLS on 443 and needs no explicit port.
  if (endpoint.https && String(port) === '443') return `${scheme}://${endpoint.host}`
  return `${scheme}://${endpoint.host}:${port}`
}
