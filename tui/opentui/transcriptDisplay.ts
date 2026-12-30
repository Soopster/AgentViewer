import { buildThreadedMessages, computeTurnDurationsMs, stripToolCallBlocks, type ThreadedMessage } from '../../lib/threading'
import type { SessionMessage } from '../../lib/types'
import {
  blocksNeedTuiAnsi,
  buildTranscriptTaskContext,
  ensureTuiAnsiHighlighter,
  ensureTuiMermaidRenderer,
  formatTranscriptCard,
  textNeedsTuiMermaid,
} from '../format'
import { hasUnloadedEarlierHistory } from '../../lib/tui/reads'
import { compactionSummary } from '../../lib/earlierHistory'
import type { DisplayRows, PageQuery, PageRow } from './transcriptPages'

/** Loads the Mermaid renderer only for a transcript that actually contains a
 *  Mermaid fence. The renderer costs ~21MB of RSS to evaluate and almost no
 *  transcript needs it, so paying for it at import — in this Worker's own VM,
 *  on top of the main one's — was the single largest avoidable allocation
 *  here. Formatting itself stays synchronous; this is the await that lets it. */
export async function ensureMermaidForTranscript(threaded: ThreadedMessage[]): Promise<void> {
  for (const msg of threaded) {
    for (const block of msg.blocks) {
      // Only text blocks reach the Mermaid path in tui/format.ts.
      if (block.type !== 'text') continue
      if (textNeedsTuiMermaid(block.text)) {
        await ensureTuiMermaidRenderer()
        return
      }
    }
  }
}

/** Loads Highlights only for a transcript whose tool output carries terminal colours. */
export async function ensureAnsiForTranscript(threaded: ThreadedMessage[]): Promise<void> {
  for (const msg of threaded) {
    if (blocksNeedTuiAnsi(msg.blocks)) {
      await ensureTuiAnsiHighlighter()
      return
    }
  }
}

export async function buildDisplayRows(rawMessages: SessionMessage[], query: PageQuery): Promise<DisplayRows> {
  // Full context for pairing, task state and durations, without installing
  // a full-delivery or incremental baseline for this background reader.
  const threaded = buildThreadedMessages(rawMessages)
  await ensureMermaidForTranscript(threaded)
  await ensureAnsiForTranscript(threaded)
  const visible = query.showToolCalls ? threaded : stripToolCallBlocks(threaded)
  const { activeForms, taskRegistry } = buildTranscriptTaskContext(visible)
  const durations = computeTurnDurationsMs(visible)
  function format(message: ThreadedMessage): PageRow {
    const card = formatTranscriptCard(message, query.density, activeForms, taskRegistry, durations.get(message.uuid), true)
    return 'deferredTool' in card ? { card, blocks: message.blocks } : { card }
  }
  const earlierHidden = hasUnloadedEarlierHistory(query.session, () => !!compactionSummary(rawMessages))
  if (!query.scrollback || query.count === 'all') return Object.assign(visible.map(format), { earlierHidden })
  // Pairing and durations need the whole thread. Only format the next
  // group when the page writer asks for it.
  return {
    length: visible.length,
    earlierHidden,
    *[Symbol.iterator]() {
      for (const message of visible) yield format(message)
    },
  }
}
