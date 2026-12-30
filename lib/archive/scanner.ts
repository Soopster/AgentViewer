// Keeps the archive up to date: lists every provider's sessions and re-reads the
// ones that changed. Reading goes through the read path only, which also mirrors
// each transcript into the search index. One scan at a time per process.
import { listProviderSessionsForIndex, INDEX_REBUILD_PROVIDERS, INDEX_REBUILD_MESSAGE_LIMIT } from '../sessionIndexOperations'
import { listViewSessionMessages } from '../sessionReads'
import { isProviderDisabled, withProviderInstance, withProviderProcessEnvironment } from '../providerInstances'
import { readClaudeHistory } from './claudeHistory'
import { runReportProcess, worksInOwnProcess } from '../ownProcess'
import { persistedSessionKey } from '../session-index/identity'
import type { AgentProvider, Session, SessionMessage } from '../types'
import { deriveRecord } from './derive'
import { readArchive, updateArchive } from './store'
import type { ArchiveRecord, ArchiveScanStatus } from './types'

const SAVE_EVERY = 20

export type ArchiveSource = {
  list: () => Promise<{ sessions: Session[]; failed: AgentProvider[] }>
  messages: (session: Session) => Promise<SessionMessage[]>
}

const providerSource: ArchiveSource = {
  async list() {
    const sessions: Session[] = []
    const failed: AgentProvider[] = []
    for (const provider of INDEX_REBUILD_PROVIDERS.filter((id) => !isProviderDisabled(id))) {
      try {
        sessions.push(...(await listProviderSessionsForIndex({ provider, includeWorktrees: true })))
      } catch {
        failed.push(provider)
      }
    }
    return { sessions, failed }
  },
  messages: async (session) => {
    const read = () =>
      listViewSessionMessages(session.sessionId, { offset: 0, limit: INDEX_REBUILD_MESSAGE_LIMIT }, session.provider, session.providerInstanceId)
    if ((session.provider ?? 'claude') !== 'claude') return read()
    const whole = () => withProviderProcessEnvironment(() => readClaudeHistory(session.sessionId))
    // A session the store import cannot read is still counted from what the transcript read gives.
    return (session.providerInstanceId ? withProviderInstance(session.providerInstanceId, 'claude', whole) : whole()).catch(read)
  },
}

let status: ArchiveScanStatus = { running: false, done: 0, total: 0, finishedAt: null, errors: 0 }
let running: Promise<void> | null = null

export function scanStatus(): ArchiveScanStatus {
  return { ...status }
}

export function sessionModified(session: Session): number {
  const value = Number(session.lastModified ?? 0)
  return Number.isFinite(value) ? value : 0
}

async function runScan(source: ArchiveSource, full: boolean): Promise<void> {
  const { sessions, failed } = await source.list()
  const known = (await readArchive()).records
  const listed = new Set<string>()
  const due: Session[] = []
  for (const session of sessions) {
    const provider = session.provider ?? 'claude'
    const key = persistedSessionKey(provider, session.sessionId, session.providerInstanceId)
    if (listed.has(key)) continue
    listed.add(key)
    const record = known[key]
    if (full || !record || record.modified !== sessionModified(session)) due.push(session)
  }
  // Newest first, so a report is useful before an old archive has finished.
  due.sort((a, b) => sessionModified(b) - sessionModified(a))
  status = { ...status, done: 0, total: due.length, errors: failed.length }

  let pending: ArchiveRecord[] = []
  const flush = async (finished: boolean) => {
    const batch = pending
    pending = []
    await updateArchive((state) => {
      for (const record of batch) state.records[record.key] = record
      if (!finished) return
      state.finishedAt = Date.now()
      // A deleted session leaves the reports; one whose provider could not be listed is kept.
      for (const [key, record] of Object.entries(state.records)) {
        if (!listed.has(key) && !failed.includes(record.provider)) delete state.records[key]
      }
    })
  }

  for (const session of due) {
    const provider = session.provider ?? 'claude'
    const key = persistedSessionKey(provider, session.sessionId, session.providerInstanceId)
    try {
      const messages = await source.messages(session)
      pending.push(
        deriveRecord(
          {
            key,
            provider,
            providerInstanceId: session.providerInstanceId,
            sessionId: session.sessionId,
            title: (session.customTitle || session.summary || session.firstPrompt || session.sessionId).slice(0, 2000),
            cwd: session.cwd ?? null,
            modified: sessionModified(session),
          },
          messages,
        ),
      )
    } catch {
      status = { ...status, errors: status.errors + 1 }
    }
    status = { ...status, done: status.done + 1 }
    if (pending.length >= SAVE_EVERY) await flush(false)
    // Deriving is synchronous work; the host's own events get a turn between sessions.
    await new Promise((resolve) => setImmediate(resolve))
  }
  await flush(true)
}

/** Starts a scan, or joins the one running. */
export function scanArchive(options: { full?: boolean; source?: ArchiveSource } = {}): Promise<void> {
  if (running) return running
  status = { ...status, running: true, done: 0, total: 0, errors: 0 }
  const full = options.full === true
  const own =
    !options.source && worksInOwnProcess()
      ? runReportProcess(['scan', '--progress', ...(full ? ['--full'] : [])], ({ done, total, errors }) => {
          if (typeof done === 'number' && typeof total === 'number') status = { ...status, done, total, errors: Number(errors) || 0 }
        })
      : Promise.resolve(false)
  running = own
    .then((ran) => (ran ? undefined : runScan(options.source ?? providerSource, full)))
    .finally(() => {
      status = { ...status, running: false, finishedAt: Date.now() }
      running = null
    })
  return running
}
