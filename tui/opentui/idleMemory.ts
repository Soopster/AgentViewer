import type { CliRenderer } from '@opentui/core'
import { collectAfterLoading, createIdleCollector, releaseCompiledCode } from './isolateMemory'
import { installMemoryCeiling, memoryLevers } from './memoryCeiling'
import { hasUnusedHiddenWindows, restHiddenWindows } from './restingWindows'
import { collectTranscriptWorker, dropUnshownTranscripts, releaseTranscriptWorkerCode } from './threadingWorkerClient'
import { TRANSCRIPT_WORKER_IS_PROCESS } from './transcriptWorkerProcess'

/** Drawing has stopped for this long: collect what it left. A collection is a 12-22ms pause. */
const SETTLE_MS = 1_500
/** Nobody has pressed anything and nothing has been drawn for this long: give the compiled code back too. */
const UNUSED_MS = 60_000

/** Keeps the renderer's isolate, and the transcript worker's, small while nothing is happening. */
export function installIdleMemory(renderer: CliRenderer): void {
  const collector = createIdleCollector(SETTLE_MS)
  let released = false
  const release = () => {
    released = true
    releaseCompiledCode()
    releaseTranscriptWorkerCode()
  }
  let unused = setTimeout(release, UNUSED_MS)
  unused.unref?.()
  // Spinners and clocks write their own cells and draw no frame, so a frame means something changed.
  let drawn = false
  const onFrame = () => {
    drawn = true
    collector.worked()
    if (released) {
      released = false
      unused = setTimeout(release, UNUSED_MS)
      unused.unref?.()
    } else unused.refresh()
  }
  renderer.on('frame', onFrame)
  let destroyed = false
  let uninstall = () => {}
  void installMemoryCeiling(
    memoryLevers({
      worker: TRANSCRIPT_WORKER_IS_PROCESS ? undefined : { collect: collectTranscriptWorker, release: releaseTranscriptWorkerCode },
      hiddenWindows: { any: hasUnusedHiddenWindows, rest: restHiddenWindows },
      dropCaches: dropUnshownTranscripts,
      release: releaseCompiledCode,
      drawn: () => drawn,
      collect: () => {
        drawn = false
        collectAfterLoading()
      },
    }),
  ).then((stop) => {
    if (destroyed) stop()
    else uninstall = stop
  })
  renderer.once('destroy', () => {
    renderer.off('frame', onFrame)
    clearTimeout(unused)
    destroyed = true
    uninstall()
  })
}
