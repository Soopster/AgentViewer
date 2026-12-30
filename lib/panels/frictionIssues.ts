// Recurring friction, filed as a GitHub issue and remembered, so the same
// pattern is not filed twice.
import { createHash } from 'node:crypto'
import { redactText } from '../archive/secrets'
import { readArchive } from '../archive/store'
import type { ArchiveFriction, ArchiveRecord } from '../archive/types'
import { mutateGithubIssue } from '../github/issues'
import { panelPath, readJson, updateJson } from './jsonFile'
import type { PanelModule } from './types'

export type FrictionPattern = {
  id: string
  kind: ArchiveFriction['kind']
  text: string
  count: number
  at: number
  cwd: string | null
  hits: { record: ArchiveRecord; item: ArchiveFriction }[]
}

const links = () => panelPath('friction-issues.json')
const normalize = (value: string) => value.toLowerCase().replace(/\d+/g, 'N').replace(/\s+/g, ' ').trim()
const clean = (value: string) => redactText(value).text

/** Friction grouped by kind, text and project; the most frequent first. */
export function frictionPatterns(records: ArchiveRecord[]): FrictionPattern[] {
  const patterns = new Map<string, FrictionPattern>()
  for (const record of records) {
    for (const item of record.friction) {
      const id = createHash('sha1')
        .update(`${record.cwd}\n${item.kind}\n${normalize(item.text)}`)
        .digest('hex')
        .slice(0, 12)
      const pattern = patterns.get(id) ?? { id, kind: item.kind, text: item.text, count: 0, at: 0, cwd: record.cwd, hits: [] }
      pattern.count += 1
      if (item.at >= pattern.at) {
        pattern.at = item.at
        pattern.text = item.text
      }
      pattern.hits.push({ record, item })
      patterns.set(id, pattern)
    }
  }
  return [...patterns.values()].sort((a, b) => b.count - a.count || b.at - a.at)
}

export function issueFor(pattern: FrictionPattern): { title: string; body: string } {
  const sessions = [...new Map(pattern.hits.map((hit) => [hit.record.key, hit.record])).values()]
  return {
    title: clean(`Agent friction (${pattern.kind}): ${pattern.text.replace(/\s+/g, ' ')}`).slice(0, 120),
    body: clean(
      [
        `Seen ${pattern.count} time${pattern.count === 1 ? '' : 's'} across ${sessions.length} session${sessions.length === 1 ? '' : 's'}.`,
        '',
        '```',
        pattern.text.slice(0, 1500).replaceAll('```', "'''"),
        '```',
        '',
        ...sessions.slice(0, 10).map((record) => `- ${record.provider} \`${record.sessionId}\``),
        '',
        `Friction pattern \`${pattern.id}\`.`,
      ].join('\n'),
    ),
  }
}

async function patterns(cwd?: string | null): Promise<FrictionPattern[]> {
  const records = Object.values((await readArchive()).records)
  return frictionPatterns(cwd ? records.filter((record) => record.cwd?.startsWith(cwd)) : records)
}

export const frictionIssues: PanelModule = {
  async read({ cwd, query }) {
    const filed = await readJson<Record<string, string>>(links(), {})
    const needle = query?.trim().toLowerCase()
    const list = (await patterns(cwd)).filter((pattern) => !needle || `${pattern.kind} ${pattern.text}`.toLowerCase().includes(needle)).slice(0, 200)
    return {
      title: 'Friction to issues',
      note: list.length ? 'Recurring friction, most frequent first.' : 'No friction recorded yet. Open Analytics → Quality once to scan sessions.',
      rows: list.map((pattern) => {
        const issue = issueFor(pattern)
        const last = pattern.hits.reduce((a, b) => (b.item.at > a.item.at ? b : a))
        return {
          id: pattern.id,
          label: pattern.text.replace(/\s+/g, ' ').slice(0, 200),
          detail: `${pattern.kind} · ${pattern.cwd ?? 'no project'}${filed[pattern.id] ? ` · ${filed[pattern.id]}` : ''}`,
          right: `×${pattern.count}`,
          body: `${issue.title}\n\n${issue.body}`,
          ref: {
            provider: last.record.provider,
            sessionId: last.record.sessionId,
            providerInstanceId: last.record.providerInstanceId,
            messageUuid: last.item.uuid,
          },
        }
      }),
      actions: [
        {
          id: 'file',
          key: 'f',
          label: 'File GitHub issue',
          row: true,
          confirm: 'Creates an issue in this project’s GitHub repository with the text shown (credentials redacted).',
        },
        { id: 'link', key: 'l', label: 'Link issue', row: true, input: 'Issue URL' },
        { id: 'unlink', key: 'u', label: 'Unlink', row: true },
      ],
    }
  },
  async act({ action, id, value }) {
    if (!id) throw new Error('Select a pattern.')
    const set = (url: string | null) =>
      updateJson<Record<string, string>>(links(), {}, (all) =>
        url ? { ...all, [id]: url } : Object.fromEntries(Object.entries(all).filter(([key]) => key !== id)),
      )
    if (action === 'unlink') {
      await set(null)
      return 'Unlinked'
    }
    if (action === 'link' && value) {
      if (!/^https:\/\/\S+$/.test(value.trim())) throw new Error('Give the issue’s https URL.')
      await set(value.trim())
      return 'Linked'
    }
    if (action === 'file') {
      const filed = (await readJson<Record<string, string>>(links(), {}))[id]
      if (filed) return `Already filed: ${filed}`
      const pattern = (await patterns()).find((entry) => entry.id === id)
      if (!pattern?.cwd) throw new Error('This pattern has no project to file it in.')
      const output = await mutateGithubIssue(pattern.cwd, { action: 'create', ...issueFor(pattern) })
      const url = /https:\/\/\S+/.exec(output)?.[0] ?? output.trim()
      await set(url)
      return `Filed ${url}`
    }
    throw new Error('Unknown action')
  },
}
