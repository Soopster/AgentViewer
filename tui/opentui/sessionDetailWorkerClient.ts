import { threadDocument, withThreadDocument } from './threadDocument'
import { rawDocument, withRawDocument } from './rawTranscript'
import type { TuiSessionDetail } from '../../lib/tui/service'
import type { Session } from '../../lib/types'
import type { TuiTranscriptCard } from '../format'
import type { TuiDensity } from '../theme'
import { readAndBuildTranscriptAsync, readTranscriptRange, type TranscriptCardOptions } from './threadingWorkerClient'

export async function readTuiSessionDetailAsync(
  session: Session,
  density: TuiDensity,
  showToolCalls: boolean,
  options?: TranscriptCardOptions,
): Promise<TuiSessionDetail> {
  // Read + normalize + thread + format all happen in the worker; only the
  // finished payload crosses back to the main thread.
  const payload = await readAndBuildTranscriptAsync(session, density, showToolCalls, options)
  const { info, transcriptCards, externalWriter, provisional, estimatedRetainedBytes } = payload
  return withThreadDocument(
    withRawDocument(
      {
        info,
        transcriptCards,
        transcriptCardsDensity: density,
        transcriptCardsShowToolCalls: showToolCalls,
        contextUsage: null,
        externalWriter,
        provisional,
        estimatedRetainedBytes,
      },
      rawDocument(payload),
    ),
    threadDocument(payload),
  )
}

// A source adapter can also serve display-only reads. Keep both capabilities
// together so an alternate detail source never silently reads another backend.
readTuiSessionDetailAsync.readRange = readTranscriptRange

/**
 * Use the worker-built cards carried by a detail only for the exact display
 * variant that produced them. This is the first-open and cache-revisit path;
 * density/tool-visibility changes still go through the worker variant cache.
 */
export function attachedTranscriptCardsForVariant(detail: TuiSessionDetail, density: TuiDensity, showToolCalls: boolean): TuiTranscriptCard[] | null {
  return detail.transcriptCardsDensity === density && detail.transcriptCardsShowToolCalls === showToolCalls ? (detail.transcriptCards ?? null) : null
}

export {
  retainTranscriptSession,
  formatTranscriptCardsAsync,
  getTranscriptCardsSync,
  readTuiComposerAffordancesAsync,
  readTuiSessionsAsync,
  readTuiSubagentSummariesAsync,
  readTuiWorkingSubagentsAsync,
  turnDurationLabelsForCards,
  warmTranscriptAsync,
} from './threadingWorkerClient'
export type { TranscriptCardOptions, TurnDurationLabels } from './threadingWorkerClient'

export { readTuiSubagentTranscriptAsync } from './threadingWorkerClient'
