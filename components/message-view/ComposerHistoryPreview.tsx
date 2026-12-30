'use client'
import type { RewindPreview, RollbackPreview } from './types'

// What a rewind or rollback would do, shown in the composer's column before
// anything is applied.
function HistoryPreview({
  title,
  summary,
  quote,
  items,
  applyLabel,
  applying,
  onApply,
  onCancel,
}: {
  title: string
  summary: string
  quote?: string
  items: Array<{ key: string; text: string }>
  applyLabel: string
  applying: boolean
  onApply: () => void
  onCancel: () => void
}) {
  return (
    <section className="brumby-web-composer-preview" aria-label={title}>
      <header>
        <strong>{title}</strong>
        <span>{summary}</span>
      </header>
      {quote ? <blockquote title={quote}>{quote}</blockquote> : null}
      {items.length > 0 ? (
        <ul>
          {items.map((item) => (
            <li key={item.key} title={item.text}>
              {item.text}
            </li>
          ))}
        </ul>
      ) : null}
      <footer>
        <button type="button" className="brumby-hover-control" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="brumby-hover-control" data-primary onClick={onApply} disabled={applying}>
          {applying ? 'Applying…' : applyLabel}
        </button>
      </footer>
    </section>
  )
}

export function ComposerRewindPreview({
  preview,
  applying,
  onApply,
  onCancel,
}: {
  preview: RewindPreview
  applying: boolean
  onApply: () => void
  onCancel: () => void
}) {
  const count = preview.filesChanged.length
  return (
    <HistoryPreview
      title="Rewind preview"
      summary={count === 0 ? 'No tracked files would change.' : `${count} file${count === 1 ? '' : 's'} would be restored to before this prompt.`}
      quote={preview.contentPreview || 'Selected prompt'}
      items={preview.filesChanged.map((file) => ({ key: file, text: file }))}
      applyLabel="Apply rewind"
      applying={applying}
      onApply={onApply}
      onCancel={onCancel}
    />
  )
}

export function ComposerRollbackPreview({
  preview,
  applying,
  onApply,
  onCancel,
}: {
  preview: RollbackPreview
  applying: boolean
  onApply: () => void
  onCancel: () => void
}) {
  return (
    <HistoryPreview
      title="Rollback preview"
      summary={`Removes the last ${preview.numTurns} turn${preview.numTurns === 1 ? '' : 's'} from the Codex thread history. Workspace files are not reverted.`}
      items={preview.turnsRemoved.map((turn) => ({ key: turn.turnId, text: turn.preview || turn.turnId }))}
      applyLabel="Apply rollback"
      applying={applying}
      onApply={onApply}
      onCancel={onCancel}
    />
  )
}
