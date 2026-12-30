// A Claude session's own entries, as the SDK hands them to a session store, for
// keeping a copy elsewhere. Other providers' SDKs expose no raw form.
import { redactText } from './secrets'

export type RawSession = {
  provider: 'claude'
  sessionId: string
  exportedAt: string
  redacted: number
  files: { subpath: string | null; entries: unknown[] }[]
}

type Import = typeof import('@anthropic-ai/claude-agent-sdk').importSessionToStore

export async function readRawSession(sessionId: string, options: { dir?: string; reveal?: boolean; load?: Import } = {}): Promise<RawSession> {
  const load = options.load ?? (await import('@anthropic-ai/claude-agent-sdk')).importSessionToStore
  const files = new Map<string, unknown[]>()
  await load(
    sessionId,
    {
      append: async (key, entries) => {
        const name = key.subpath ?? ''
        files.set(name, [...(files.get(name) ?? []), ...entries])
      },
      load: async () => null,
    },
    { dir: options.dir, includeSubagents: true },
  )
  if (!files.size) throw new Error(`No Claude session ${sessionId}.`)
  let redacted = 0
  // Strings are redacted one by one, so the entries stay valid JSON.
  const clean = (value: unknown): unknown => {
    if (typeof value === 'string') {
      const result = redactText(value)
      if (result.text !== value) redacted += 1
      return result.text
    }
    if (Array.isArray(value)) return value.map(clean)
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, clean(entry)]))
    return value
  }
  const out = [...files].map(([subpath, entries]) => ({ subpath: subpath || null, entries: options.reveal ? entries : entries.map(clean) }))
  return { provider: 'claude', sessionId, exportedAt: new Date().toISOString(), redacted, files: out }
}

/** Sends one session to a server of the user's choosing. Plain HTTP only to this machine. */
export async function uploadRawSession(session: RawSession, url: string, token?: string): Promise<void> {
  const target = new URL(url)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)
  if (target.protocol !== 'https:' && !(target.protocol === 'http:' && local)) throw new Error('Upload takes an https URL.')
  const response = await fetch(target, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(session),
  })
  if (!response.ok) throw new Error(`The server answered ${response.status}`)
}
