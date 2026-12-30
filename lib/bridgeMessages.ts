import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { sanitizeChannelBridgeOutbox, type ChannelBridgeOutboxEntry, type ChannelBridgeOutboxStorage } from './channelBridgeOutbox'
import { readJson, updateJson } from './panels/jsonFile'
import { sessionIdentityKey } from './sessionIdentity'
import type { AgentProvider } from './types'

// Bridge messages are local-only, read-only history of sent/reply messages.
// Stored one flat JSON file under .brumby-data/, keyed by `${provider}::${sessionId}`.
const DATA_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), '.brumby-data')
const BRIDGE_MESSAGES_FILE = path.join(DATA_DIR, 'bridge-messages.json')
const CHANNEL_OUTBOX_FILE = path.join(DATA_DIR, 'channel-bridge-outbox.json')

export type BridgeMessage = {
  provider: AgentProvider
  sessionId: string
  providerInstanceId?: string
  kind: 'sent' | 'reply'
  text: string
  timestamp: string
}

type BridgeMessageStore = Record<string, BridgeMessage[]>

let outboxCache: ChannelBridgeOutboxEntry[] | null = null

function storeKey(provider: AgentProvider | undefined, sessionId: string, providerInstanceId?: string): string {
  // The default connection keeps its original key; a configured account has its own history.
  return !providerInstanceId || providerInstanceId === (provider ?? 'claude')
    ? `${provider ?? 'claude'}::${sessionId}`
    : sessionIdentityKey({ provider, providerInstanceId, sessionId })
}

function sanitizeBridgeMessage(value: unknown): BridgeMessage | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.text !== 'string' || typeof record.sessionId !== 'string') return null
  const kind = record.kind === 'sent' || record.kind === 'reply' ? record.kind : null
  if (!kind) return null
  const provider = (typeof record.provider === 'string' ? record.provider : 'claude') as AgentProvider
  return {
    provider,
    sessionId: record.sessionId,
    ...(typeof record.providerInstanceId === 'string' ? { providerInstanceId: record.providerInstanceId } : {}),
    kind,
    text: record.text,
    timestamp: typeof record.timestamp === 'string' ? record.timestamp : new Date().toISOString(),
  }
}

function sanitizeStore(parsed: unknown): BridgeMessageStore {
  const store: BridgeMessageStore = {}
  if (!parsed || typeof parsed !== 'object') return store
  for (const [key, list] of Object.entries(parsed as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue
    const records = list.map(sanitizeBridgeMessage).filter((entry): entry is BridgeMessage => entry !== null)
    if (records.length > 0) store[key] = records
  }
  return store
}

// Read from disk each time: the web server and a TUI both append here. A file that cannot be read throws.
const loadStore = async (): Promise<BridgeMessageStore> => sanitizeStore(await readJson<unknown>(BRIDGE_MESSAGES_FILE, {}))

export async function loadBridgeMessagesForSession(
  provider: AgentProvider | undefined,
  sessionId: string,
  providerInstanceId?: string,
): Promise<BridgeMessage[]> {
  if (provider && provider !== 'claude') return []
  return (await loadStore())[storeKey(provider, sessionId, providerInstanceId)] ?? []
}

export async function addBridgeMessage(
  provider: AgentProvider | undefined,
  sessionId: string,
  kind: 'sent' | 'reply',
  text: string,
  timestamp?: string,
  providerInstanceId?: string,
): Promise<void> {
  if (provider && provider !== 'claude') {
    throw new Error('The channel bridge is only available for Claude sessions')
  }
  const key = storeKey(provider, sessionId, providerInstanceId)
  const message: BridgeMessage = {
    provider: provider ?? 'claude',
    ...(providerInstanceId ? { providerInstanceId } : {}),
    sessionId,
    kind,
    text,
    timestamp: timestamp ?? new Date().toISOString(),
  }
  await updateJson<unknown>(BRIDGE_MESSAGES_FILE, {}, (parsed) => {
    const store = sanitizeStore(parsed)
    store[key] = [...(store[key] ?? []), message]
    return store
  })
}

export async function clearBridgeMessagesForSession(provider: AgentProvider | undefined, sessionId: string, providerInstanceId?: string): Promise<void> {
  if (provider && provider !== 'claude') return
  // The TUI files every account's messages under the default key.
  const keys = [storeKey(provider, sessionId), storeKey(provider, sessionId, providerInstanceId)]
  const existing = await loadStore()
  if (!keys.some((key) => key in existing)) return
  await updateJson<unknown>(BRIDGE_MESSAGES_FILE, {}, (parsed) => {
    const store = sanitizeStore(parsed)
    for (const key of keys) delete store[key]
    return store
  })
}

async function loadChannelBridgeFileOutbox(): Promise<ChannelBridgeOutboxEntry[]> {
  if (outboxCache) return outboxCache
  try {
    outboxCache = sanitizeChannelBridgeOutbox(JSON.parse(await readFile(CHANNEL_OUTBOX_FILE, 'utf8')))
  } catch {
    outboxCache = []
  }
  return outboxCache
}

async function saveChannelBridgeFileOutbox(entries: ChannelBridgeOutboxEntry[]): Promise<void> {
  const next = sanitizeChannelBridgeOutbox(entries)
  await mkdir(DATA_DIR, { recursive: true })
  const temporaryPath = path.join(DATA_DIR, `.channel-bridge-outbox.${process.pid}.${randomUUID()}.tmp`)
  await writeFile(temporaryPath, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 })
  await rename(temporaryPath, CHANNEL_OUTBOX_FILE)
  outboxCache = next
}

export const channelBridgeFileOutboxStorage: ChannelBridgeOutboxStorage = {
  load: loadChannelBridgeFileOutbox,
  save: saveChannelBridgeFileOutbox,
}
