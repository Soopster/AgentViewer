import { hasCardPatch, hasExpandedContent, hasTranscriptText, packedMarkdownLength } from '../transcriptBodies'
import type { TuiTranscriptCard } from '../../format'

// A stream "ghost" card renders nothing (or only the "No visible content"
// placeholder) in Stream view: no real body lines, no markdown, no code, no
// diff. TranscriptCard already collapses these to zero height via
// streamHasBody; filtering them out of the visible list as well keeps them
// from remaining as invisible j/k cursor stops.
export function isStreamGhostCard(card: TuiTranscriptCard): boolean {
  if (card.key.startsWith('agents-tools:')) return false
  if (hasCardPatch(card)) return false
  if (packedMarkdownLength(card) ?? card.markdownContent?.trim().length) return false
  return !hasTranscriptText(card.lines) && !hasExpandedContent(card)
}

export function visibleTranscriptContent(card: TuiTranscriptCard, view: import('../scrollbackDocument').ScrollbackView) {
  if (!view.showSubagents && card.subagentDepth) return false
  if (card.contentKind === 'summary') return view.showClaudeSummaries !== false
  if (card.contentKind === 'notification') return view.showBackgroundNotifications !== false
  return view.showThinking || !isThinkingOnlyCard(card)
}

export function isThinkingOnlyCard(card: TuiTranscriptCard): boolean {
  if (card.contentKind) return card.contentKind === 'thinking'
  return Boolean(card.thinkingTranscript) || (card.lines.length > 0 && card.lines.every((line) => line.tone === 'thinking'))
}

export function streamGroupKey(first: string, last: string, count: number) {
  return `agents-tools:${first}:${last}:${count}`
}
