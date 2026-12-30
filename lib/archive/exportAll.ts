// Everything the archive holds, for the CLI and the agent tools. Settings that
// carry credentials or machine paths (sync, embeddings, search mode) are not data.
import { readdir } from 'node:fs/promises'
import { buildThreadedMessages } from '../threading'
import { computeAnalytics } from '../analytics'
import { panelPath, readJson } from '../panels/jsonFile'
import { readAnnotations } from '../sessionAnnotations.mjs'
import { listViewSessionMessages } from '../sessionReads'
import type { AgentProvider } from '../types'
import { readArchive } from './store'
import { readClaudeHistory } from './claudeHistory'
import { withProviderInstance, withProviderProcessEnvironment } from '../providerInstances'
import type { ArchiveRange } from './types'
import { rangeStart } from './reports'
import { sessionRow } from './rows'

const stored = (name: string) => () => readJson<unknown>(panelPath(name), null)

export const STORED_DATA = {
  records: async () => Object.values((await readArchive()).records),
  'imported-usage': stored('usage-imports.json'),
  insights: stored('insights.json'),
  annotations: async () => readAnnotations(),
  trash: stored('trash.json'),
  projects: stored('projects.json'),
  diagnostics: stored('diagnostics.json'),
  automated: stored('automated.json'),
  pricing: stored('pricing.json'),
  recall: stored('recall.json'),
  friction: stored('friction-issues.json'),
  'image-text': stored('image-text.json'),
  'imported-chats': async () => {
    const names = await readdir(panelPath('imports')).catch(() => [] as string[])
    return Promise.all(names.filter((name) => name.endsWith('.json')).map((name) => readJson<unknown>(panelPath('imports', name), null)))
  },
} satisfies Record<string, () => Promise<unknown>>

export type StoredKind = keyof typeof STORED_DATA

export async function exportAllData(): Promise<Record<string, unknown>> {
  const entries = await Promise.all(Object.entries(STORED_DATA).map(async ([kind, read]) => [kind, await read()] as const))
  return { exportedAt: new Date().toISOString(), ...Object.fromEntries(entries) }
}

export type SessionFilter = { range?: ArchiveRange; project?: string | null; provider?: string | null }

/** One content-free row per session, newest first. */
export async function sessionRows({ range = 'all', project, provider }: SessionFilter = {}) {
  const since = rangeStart(range, Date.now())
  const annotations = readAnnotations()
  return Object.values((await readArchive()).records)
    .filter(
      (record) => (record.endedAt ?? record.modified) >= since && (!provider || record.provider === provider) && (!project || record.cwd?.startsWith(project)),
    )
    .sort((a, b) => (b.endedAt ?? b.modified) - (a.endedAt ?? a.modified))
    .map((record) => ({ ...sessionRow(record), ...annotations[record.sessionId] }))
}

/** What the "This session" view computes: tokens, cost, tools, files and timing of one session. */
export async function sessionAnalytics(provider: AgentProvider, sessionId: string) {
  const record = Object.values((await readArchive()).records).find((entry) => entry.sessionId === sessionId && entry.provider === provider)
  const read = () => listViewSessionMessages(sessionId, { offset: 0, limit: 100_000 }, provider, record?.providerInstanceId)
  // Claude's transcript read stops at the last compaction; the reports count everything.
  const whole = () => withProviderProcessEnvironment(() => readClaudeHistory(sessionId))
  const raw =
    provider !== 'claude'
      ? await read()
      : await (record?.providerInstanceId ? withProviderInstance(record.providerInstanceId, 'claude', whole) : whole()).catch(read)
  const analytics = computeAnalytics({ info: null, rawMessages: raw, threadedMessages: buildThreadedMessages(raw) })
  return { ...analytics, provider, model: analytics.models[0]?.model ?? analytics.model, compacted: provider === 'claude' ? false : analytics.compacted }
}

/** Sets and maps are written as lists and objects, which plain JSON would drop. */
export const toJson = (value: unknown, indent = 2) =>
  JSON.stringify(value, (_key, entry) => (entry instanceof Set ? [...entry] : entry instanceof Map ? Object.fromEntries(entry) : entry), indent)
