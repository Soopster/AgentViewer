import { useMemo } from 'react'
import { useWorkspaceContext } from './workspaceContext'
import { readTuiSessionDetailAsync, retainTranscriptSession } from './sessionDetailWorkerClient'
import { TranscriptSessionLoader } from './transcriptSessionLoader'
import { mainTranscriptBudget, TRANSCRIPT_CACHE_BYTES } from './sessionCacheBudget'

function createLoader() {
  return new TranscriptSessionLoader(readTuiSessionDetailAsync, 8, TRANSCRIPT_CACHE_BYTES, 2500, retainTranscriptSession, mainTranscriptBudget)
}

export function useTranscriptSessionLoader() {
  const runtime = useWorkspaceContext()?.runtime
  return useMemo(() => (runtime ? runtime.get('ref:transcriptSessionLoader', createLoader, false) : createLoader()), [runtime])
}
