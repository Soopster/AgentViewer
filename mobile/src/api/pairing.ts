// Turns the link a computer shows into a credential for this phone. No Nitro imports: the smoke runs it under Bun.
import { allowsCredentials } from '../../../lib/secureTransport.mjs'
import { ApiError, errorFrom, type Fetch } from './client'

export type Machine = {
  id: string
  name: string
  origin: string
  /** This phone's own credential on that computer. Kept only in the Keychain or Keystore. */
  credential: string
  scope: 'full' | 'read-only'
}

const COOKIE = 'agent_viewer_remote_token'

/** Reads `https://host/pair#token=…`, or the same link inside `brumby://pair?url=…`. */
export function parsePairingLink(raw: string): { origin: string; token: string } {
  let text = raw.trim()
  const wrapped = /^brumby:\/\/pair\/?\?(?:.*&)?url=([^&#]+)/i.exec(text)
  try {
    if (wrapped) text = decodeURIComponent(wrapped[1]!)
  } catch {
    throw new Error('That pairing link is damaged. Copy it again.')
  }
  const parts = /^(https?:\/\/[^/?#]+)\/pair\/?#(?:.*&)?token=([^&]+)/i.exec(text)
  if (!parts) throw new Error('That is not a pairing link. Copy the whole link from Remote access on your computer.')
  // `https://trusted@evil` names evil as the host, which is not what a person reads.
  if (parts[1]!.includes('@')) throw new Error('That pairing link is not one Agent Viewer makes.')
  const origin = new URL(parts[1]!).origin
  if (!allowsCredentials(origin)) throw new Error('Pairing needs an HTTPS link.')
  return { origin, token: decodeURIComponent(parts[2]!) }
}

function credentialFrom(cookies: readonly string[]): string | null {
  for (const cookie of cookies) {
    const match = new RegExp(`(?:^|,\\s*)${COOKIE}=([^;,\\s]+)`).exec(cookie)
    if (match) return decodeURIComponent(match[1]!)
  }
  return null
}

/** Spends the single-use link. A link that fails here has to be made again. */
export async function pair(fetch: Fetch, link: string, device: string): Promise<Machine> {
  const { origin, token } = parsePairingLink(link)
  const response = await fetch(`${origin}/api/remote/handshake`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'User-Agent': device },
    credentials: 'omit',
  })
  if (response.status === 401) throw new ApiError('This link has expired or was already used. Make a new one on your computer.', 401)
  if (!response.ok) throw await errorFrom(response)
  const credential = credentialFrom(response.headers.getSetCookie())
  if (!credential) throw new Error('The computer accepted the link but sent no credential.')
  const body = await response.json() as { scope?: unknown }
  return {
    id: origin,
    name: new URL(origin).hostname.split('.')[0]!,
    origin,
    credential,
    scope: body.scope === 'full' ? 'full' : 'read-only',
  }
}
