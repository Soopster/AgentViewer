import type { TuiTranscriptCard, TuiTranscriptCardLine } from '../../format'

// A stream "ghost" card renders nothing (or only the "No visible content"
// placeholder) in Stream view: no real body lines, no markdown, no code, no
// diff. TranscriptCard already collapses these to zero height via
// streamHasBody; filtering them out of the visible list as well keeps them
// from remaining as invisible j/k cursor stops.
export function isStreamGhostCard(card: TuiTranscriptCard): boolean {
  if (card.key.startsWith('agents-tools:')) return false
  if (card.editDiff) return false
  if (card.markdownContent && card.markdownContent.trim().length > 0) return false
  const hasRealLine = (lines: TuiTranscriptCardLine[]) => lines.some((line) => {
    const text = line.text.trim()
    return text.length > 0 && text !== 'No visible content'
  })
  return !hasRealLine(card.lines) && !card.codeBlocks?.length && !hasRealLine(card.expandedLines)
}
