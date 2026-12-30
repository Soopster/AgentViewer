// What each Codex turn cost, kept per thread. Codex's history (`thread/read`,
// `thread/turns/list`) carries no token usage, and `account/usage/read` answers
// only where the account's billing route allows; usage exists only as live
// `thread/tokenUsage/updated` notifications. So the send path records each turn
// it runs (`createCodexTurnSpend`), and the read path puts it back on the turn's
// messages (`mapCodexThreadToMessages`), which is where Analytics and Cost of
// code read usage from. Turns run outside Brumby stay unpriced.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { currentProviderInstanceId } from './providerInstances'

export type CodexTurnUsage = {
  /** Input tokens not read from cache. */
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens?: number
  model: string | null
  /** Some of the turn's requests may have gone unobserved (see `createCodexTurnSpend`). */
  partial: boolean
  at: number
}

export type CodexTurnUsageMap = Record<string, CodexTurnUsage>

const MAX_TURNS = 2_000

function filename(sessionId: string) {
  return path.join(
    /* turbopackIgnore: true */ process.cwd(),
    '.brumby-data',
    'codex-turn-usage',
    encodeURIComponent(currentProviderInstanceId('codex')),
    `${encodeURIComponent(sessionId)}.json`,
  )
}

const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function valid(value: unknown): value is CodexTurnUsage {
  if (!value || typeof value !== 'object') return false
  const usage = value as CodexTurnUsage
  return (
    count(usage.inputTokens) &&
    count(usage.outputTokens) &&
    count(usage.cacheReadTokens) &&
    (usage.cacheWriteTokens === undefined || count(usage.cacheWriteTokens)) &&
    (usage.model === null || typeof usage.model === 'string') &&
    typeof usage.partial === 'boolean' &&
    Number.isFinite(usage.at)
  )
}

export async function readCodexTurnUsage(sessionId: string): Promise<CodexTurnUsageMap> {
  try {
    const data: unknown = JSON.parse(await readFile(filename(sessionId), 'utf8'))
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {}
    return Object.fromEntries(Object.entries(data).filter(([, value]) => valid(value)))
  } catch {
    return {}
  }
}

const writes = new Map<string, Promise<void>>()

/** Records one turn's usage; writes for a thread are serialized, and the newest `MAX_TURNS` are kept. */
export function saveCodexTurnUsage(sessionId: string, turnId: string, usage: CodexTurnUsage): Promise<void> {
  const file = filename(sessionId)
  const write = (writes.get(file) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      const prior = await readCodexTurnUsage(sessionId)
      delete prior[turnId]
      const entries = Object.entries({ ...prior, [turnId]: usage }).slice(-MAX_TURNS)
      await mkdir(path.dirname(file), { recursive: true })
      const temp = `${file}.${randomUUID()}.tmp`
      await writeFile(temp, JSON.stringify(Object.fromEntries(entries)), 'utf8')
      await rename(temp, file)
    })
  writes.set(file, write)
  void write
    .finally(() => {
      if (writes.get(file) === write) writes.delete(file)
    })
    .catch(() => {})
  return write
}
