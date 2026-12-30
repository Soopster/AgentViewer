import { useMemo } from 'react'
import { useCellValue, type Cell } from '../cell'
import type { TranscriptDiffControls } from './SplitTranscriptPane'

type Values = Pick<
  TranscriptDiffControls,
  | 'diffNotes'
  | 'diffDraft'
  | 'hoveredDiffAnchor'
  | 'diffPlainCardKeys'
  | 'diffHiddenLineNumberCardKeys'
  | 'diffHiddenHunkHeaderCardKeys'
  | 'diffRowCursorByCardKey'
  | 'diffSelectionAnchorByCardKey'
>

/** Review state of the diffs in a transcript. Only the windows drawing them read it, so hovering a row or typing a note is theirs to render. */
export type TranscriptDiffSource = Omit<TranscriptDiffControls, keyof Values> & {
  cells: { [Key in keyof Values]: Pick<Cell<Values[Key]>, 'get' | 'subscribe'> }
}

export function useTranscriptDiffControls(source: TranscriptDiffSource): TranscriptDiffControls {
  const { cells, ...actions } = source
  const diffNotes = useCellValue(cells.diffNotes)
  const diffDraft = useCellValue(cells.diffDraft)
  const hoveredDiffAnchor = useCellValue(cells.hoveredDiffAnchor)
  const diffPlainCardKeys = useCellValue(cells.diffPlainCardKeys)
  const diffHiddenLineNumberCardKeys = useCellValue(cells.diffHiddenLineNumberCardKeys)
  const diffHiddenHunkHeaderCardKeys = useCellValue(cells.diffHiddenHunkHeaderCardKeys)
  const diffRowCursorByCardKey = useCellValue(cells.diffRowCursorByCardKey)
  const diffSelectionAnchorByCardKey = useCellValue(cells.diffSelectionAnchorByCardKey)
  return useMemo(
    () => ({
      ...actions,
      diffNotes,
      diffDraft,
      hoveredDiffAnchor,
      diffPlainCardKeys,
      diffHiddenLineNumberCardKeys,
      diffHiddenHunkHeaderCardKeys,
      diffRowCursorByCardKey,
      diffSelectionAnchorByCardKey,
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }),
    [
      source,
      diffNotes,
      diffDraft,
      hoveredDiffAnchor,
      diffPlainCardKeys,
      diffHiddenLineNumberCardKeys,
      diffHiddenHunkHeaderCardKeys,
      diffRowCursorByCardKey,
      diffSelectionAnchorByCardKey,
    ],
  )
}
