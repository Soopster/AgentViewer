// Secret scan: credentials found in transcripts, redacted.
import { fmtNum } from '../../analytics'
import type { ArchiveBlock } from '../types'
import { inRange, refOf, when, type ReportContext } from './shared'

export function secretsReport({ view, window }: ReportContext): ArchiveBlock[] {
  const found = window.records
    .flatMap((record) =>
      record.secrets
        .filter((secret) => (view === 'all' || secret.confidence === 'definite') && inRange(window, secret.at))
        .map((secret) => ({ secret, record })),
    )
    .sort((a, b) => b.secret.at - a.secret.at)
  const unique = new Set(found.map((entry) => entry.secret.hash))
  return [
    {
      kind: 'tiles',
      tiles: [
        { label: 'Distinct secrets', value: fmtNum(unique.size), tone: unique.size ? 'bad' : 'good', strong: true },
        { label: 'Occurrences', value: fmtNum(found.length) },
        { label: 'Sessions', value: fmtNum(new Set(found.map((entry) => entry.record.key)).size) },
      ],
    },
    {
      kind: 'table',
      title: 'Findings',
      empty: 'No secrets found in the transcripts of this range.',
      columns: [{ label: 'When' }, { label: 'Rule' }, { label: 'Redacted value', grow: true }, { label: 'In' }, { label: 'Session' }],
      rows: found.slice(0, 200).map(({ secret, record }) => ({
        cells: [when(secret.at), secret.rule, secret.preview, secret.where, record.title],
        ref: refOf(record, secret.uuid),
        tone: secret.confidence === 'definite' ? ('bad' as const) : ('warn' as const),
      })),
    },
    { kind: 'note', tone: 'dim', text: 'Values are never stored. A secret that reached a transcript should be treated as exposed and rotated.' },
  ]
}
