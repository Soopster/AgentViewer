// Recent edits: one row per file, opening onto the edits that touched it.
import type { ArchiveBlock } from '../types'
import { inRange, plural, projectName, projectRoot, refOf, when, type ReportContext } from './shared'

const FILE_PAGE = 100
const EDITS_SHOWN = 10

export function editsReport({ window, option }: ReportContext, filter = ''): ArchiveBlock[] {
  const wanted = filter.trim().toLowerCase()
  const edits = window.records
    .flatMap((record) => record.edits.filter((edit) => inRange(window, edit.at) && edit.path.toLowerCase().includes(wanted)).map((edit) => ({ edit, record })))
    .sort((a, b) => b.edit.at - a.edit.at)
  const files = new Map<string, { path: string; root: string; entries: typeof edits }>()
  for (const entry of edits) {
    const root = projectRoot(entry.record.cwd)
    const key = `${root}\n${entry.edit.path}`
    const file = files.get(key) ?? { path: entry.edit.path, root, entries: [] }
    file.entries.push(entry)
    files.set(key, file)
  }
  const pages = Math.max(1, Math.ceil(files.size / FILE_PAGE))
  const page = Number(
    option(
      'page',
      'Page',
      Array.from({ length: pages }, (_, index) => [String(index + 1), `${index + 1} of ${pages}`] as [string, string]),
    ),
  )
  return [
    {
      kind: 'groups',
      controls: pages > 1 ? ['page'] : undefined,
      title: `${plural(files.size, 'file')} changed · ${plural(edits.length, 'edit')}`,
      empty: wanted ? `No edited file matches “${filter.trim()}”.` : 'No edits in this range.',
      rows: [...files].slice((page - 1) * FILE_PAGE, page * FILE_PAGE).map(([key, file]) => ({
        id: key, // A file outside the session's project keeps its own path.
        label: file.path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(file.path) ? file.path : `${projectName(file.root)}/${file.path}`,
        detail: `${plural(file.entries.length, 'edit')} · ${plural(new Set(file.entries.map((entry) => entry.record.key)).size, 'session')}`,
        right: when(file.entries[0].edit.at),
        ref: refOf(file.entries[0].record, file.entries[0].edit.uuid),
        children: file.entries.slice(0, EDITS_SHOWN).map(({ edit, record }) => ({
          label: record.title,
          detail: `${edit.tool} · ${record.provider}`,
          right: when(edit.at),
          ref: refOf(record, edit.uuid),
        })),
        more: Math.max(0, file.entries.length - EDITS_SHOWN),
      })),
    },
  ]
}
