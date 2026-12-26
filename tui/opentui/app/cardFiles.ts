// The files a transcript card is about: the ones its tool calls changed, the
// ones its reads returned, and the file a diff card shows. ⌃E on such a card
// opens the editor there instead of on nothing in particular.
import type { TuiTranscriptCard } from '../../format'
import { diffMetaFilePath } from './transcriptRows'

export function cardFilePaths(card: TuiTranscriptCard | null | undefined): string[] {
  if (!card) return []
  const paths: string[] = []
  const add = (path: string | null | undefined) => {
    const trimmed = path?.trim()
    if (trimmed && !paths.includes(trimmed)) paths.push(trimmed)
  }
  for (const edit of card.fileEdits ?? []) add(edit.path)
  for (const block of card.codeBlocks ?? []) add(block.filePath)
  if (card.category === 'diff') add(diffMetaFilePath(card))
  return paths
}

let last: { cardKey: string; index: number } | null = null

/**
 * The card's file to open next: its first, then each further one on repeated
 * presses on the same card. Null when the card names no file.
 */
export function nextCardFile(card: TuiTranscriptCard | null | undefined): { path: string; index: number; count: number } | null {
  const paths = cardFilePaths(card)
  if (!card || paths.length === 0) return null
  const index = last && last.cardKey === card.key ? (last.index + 1) % paths.length : 0
  last = { cardKey: card.key, index }
  return { path: paths[index]!, index, count: paths.length }
}
