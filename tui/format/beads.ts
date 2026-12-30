// A call that worked the Beads board, as terminal card lines. Parsing: lib/beads/activity.ts.
import { describeBeadActivity, detectBeadActivities } from '../../lib/beads/activity'
import type { ToolThread } from '../../lib/threading'
import type { TuiTranscriptCardLine } from './types'

export function formatBeadsTool(thread: ToolThread, expanded: boolean, input: unknown, output: string): TuiTranscriptCardLine[] | null {
  if (!thread.result) return null
  const items = detectBeadActivities(thread.toolUse.name, input, output, !!thread.result.is_error)
  if (!items.length) return null
  const lines: TuiTranscriptCardLine[] = items.map((item) => ({
    text: describeBeadActivity(item).slice(0, 160),
    tone: item.failed ? 'result_error' : 'result_ok',
  }))
  if (expanded) for (const text of output.split('\n').slice(0, 40)) if (text.trim()) lines.push({ text: `  ${text.slice(0, 200)}`, tone: 'muted' })
  return lines
}
