// AgentsView's session list filters, as words in the search box.
import { projectName, projectRoot } from '../archive/reports/shared'
import { readArchive } from '../archive/store'
import type { ArchiveRecord } from '../archive/types'
import { labelSession, readAnnotations } from '../sessionAnnotations.mjs'
import { listLinkedPullRequestSessions } from '../sessionInbox'
import { applyProjectRules, readProjectRules } from './projectMap'
import type { PanelModule } from './types'

const ACTIVE_MS = 10 * 60_000
const STALE_MS = 60 * 60_000
const SHOWN = 200

export type SessionStatus = 'active' | 'stale' | 'unclean' | 'ok'
export function sessionStatus(record: ArchiveRecord, now: number): SessionStatus {
  const idle = now - (record.endedAt ?? record.modified)
  if (idle < ACTIVE_MS) return 'active'
  if (!record.vitals.orphan) return 'ok'
  return idle < STALE_MS ? 'stale' : 'unclean'
}

export const FILTER_HELP =
  'agent:claude project:name min:3 status:active|stale|unclean label:k=v pr:owner/repo#1 -single -automated -unknown, other words match titles'

type Extra = { labels: (id: string) => string[]; pr: (record: ArchiveRecord) => string; now: number }

export function matchesFilter(record: ArchiveRecord, query: string, extra: Extra): boolean {
  for (const word of query.trim().split(/\s+/).filter(Boolean)) {
    const [, key, value] = /^(agent|project|min|status|label|pr):(.+)$/i.exec(word) ?? []
    const flag = word.toLowerCase()
    const ok =
      flag === '-single'
        ? record.prompts > 1
        : flag === '-automated'
          ? record.health.archetype !== 'automation'
          : flag === '-unknown'
            ? Boolean(record.cwd)
            : !key
              ? `${record.title} ${record.sessionId}`.toLowerCase().includes(flag)
              : key === 'agent'
                ? record.provider === value.toLowerCase()
                : key === 'project'
                  ? projectName(projectRoot(record.cwd)).toLowerCase().includes(value.toLowerCase())
                  : key === 'min'
                    ? record.prompts >= Number(value)
                    : key === 'status'
                      ? sessionStatus(record, extra.now) === value.toLowerCase()
                      : key === 'label'
                        ? extra.labels(record.sessionId).includes(value)
                        : // owner/repo#12 against the linked pull request's address.
                          `${extra.pr(record)}/`.toLowerCase().includes(`/${value.toLowerCase().replace('#', '/pull/')}/`)
    if (!ok) return false
  }
  return true
}

export async function findSessions(query: string, now = Date.now()) {
  const records = applyProjectRules(Object.values((await readArchive()).records), await readProjectRules())
  const annotations = readAnnotations()
  const linked = new Map((await listLinkedPullRequestSessions()).map((row) => [`${row.provider}:${row.sessionId}`, row.linkedPr.url]))
  const extra: Extra = { now, labels: (id) => annotations[id]?.labels ?? [], pr: (record) => linked.get(`${record.provider}:${record.sessionId}`) ?? '' }
  return records
    .filter((record) => matchesFilter(record, query, extra))
    .sort((a, b) => (b.endedAt ?? b.modified) - (a.endedAt ?? a.modified))
    .map((record) => ({ record, status: sessionStatus(record, now), labels: extra.labels(record.sessionId) }))
}

export const sessionFilter: PanelModule = {
  async read({ query = '' }) {
    const found = await findSessions(query)
    return {
      title: 'Find sessions',
      note:
        !query && !found.length
          ? 'No sessions on record yet. Open Analytics or run `brumby report scan`.'
          : `${found.length} sessions${found.length > SHOWN ? `, newest ${SHOWN} shown` : ''}. Search: ${FILTER_HELP}`,
      rows: found.slice(0, SHOWN).map(({ record, status, labels }) => ({
        id: record.sessionId,
        label: record.title || record.sessionId,
        detail: [record.provider, projectName(projectRoot(record.cwd)), `${record.prompts} prompts`, ...labels].join(' · '),
        right: `${status === 'ok' ? '' : `${status} · `}${new Date(record.endedAt ?? record.modified).toISOString().slice(0, 10)}`,
        ref: record.imported ? undefined : { provider: record.provider, sessionId: record.sessionId, providerInstanceId: record.providerInstanceId },
      })),
      actions: [{ id: 'label', key: 'l', label: 'add label', row: true, input: 'Label, e.g. ticket=ABC' }],
    }
  },
  async act({ action, id, value = '' }) {
    if (action !== 'label' || !id || !value.trim()) throw new Error('Select a session and give a label.')
    labelSession(id, [value.trim()])
    return 'Label added'
  },
}
