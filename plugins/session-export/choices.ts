// What the export view offers, shared by both renderers.
import type { ArchiveExportRequest } from '../../lib/plugins/archive'

export type ExportChoice = { id: string; label: string; target: ArchiveExportRequest['target']; format: ArchiveExportRequest['format']; confirm?: string }

export const EXPORT_CHOICES: readonly ExportChoice[] = [
  { id: 'copy', label: 'Copy as Markdown', target: 'text', format: 'markdown' },
  { id: 'md', label: 'Save Markdown file', target: 'file', format: 'markdown' },
  { id: 'html', label: 'Save HTML file', target: 'file', format: 'html' },
  {
    id: 'gist',
    label: 'Publish secret gist',
    target: 'gist',
    format: 'markdown',
    confirm: 'This uploads the conversation to GitHub (unlisted). Choose again to publish.',
  },
  {
    id: 'gist-public',
    label: 'Publish public gist',
    target: 'gist-public',
    format: 'markdown',
    confirm: 'This publishes the conversation on GitHub where ANYONE can find and read it. Choose again to publish.',
  },
]

export const exportSummary = (location: string | null, redacted: number) =>
  `${location ?? 'Copied to the clipboard'}${redacted ? ` · ${redacted} secret${redacted === 1 ? '' : 's'} redacted` : ''}`
