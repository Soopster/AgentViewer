import type { TuiTranscriptCard, TuiTranscriptCardLine } from '../../format'

export const TOOL_OUTPUT_PREVIEW_LINES = 6

/** Limit output only, retaining the command heading and any failure indicator. */
export function toolOutputPreview(card: TuiTranscriptCard, bodyLines: TuiTranscriptCardLine[]) {
  if (card.category === 'diff') {
    let output = 0
    const lines = bodyLines.filter((line) => !line.belowDiff || ++output <= TOOL_OUTPUT_PREVIEW_LINES)
    return output > TOOL_OUTPUT_PREVIEW_LINES ? { lines, hidden: output - TOOL_OUTPUT_PREVIEW_LINES } : null
  }
  if (
    card.category !== 'technical' ||
    card.thinkingTranscript ||
    card.asyncQuestions?.length ||
    (card as TuiTranscriptCard & { agentToolCards?: unknown[] }).agentToolCards?.length
  )
    return null
  const limit = TOOL_OUTPUT_PREVIEW_LINES + (bodyLines[0]?.tone === 'tool' ? 1 : 0)
  // Count every physical line for the toggle, but materialize only visible
  // fragments and the first hidden failure. A trailing newline counts too.
  const lines: TuiTranscriptCardLine[] = []
  let total = 0
  let failure: TuiTranscriptCardLine | undefined
  for (const line of bodyLines) {
    let start = 0
    while (true) {
      const end = line.text.indexOf('\n', start)
      if (total < limit || (!failure && line.tone === 'result_error')) {
        const fragment = start === 0 && end < 0 ? line : { ...line, text: line.text.slice(start, end < 0 ? undefined : end) }
        if (total < limit) lines.push(fragment)
        else failure = fragment
      }
      total++
      if (end < 0) break
      start = end + 1
    }
  }
  if (total <= limit) return null
  if (failure) lines[limit - 1] = failure
  return { lines, hidden: total - limit }
}
