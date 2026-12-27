import type { CliRenderer } from '@opentui/core'
import { createIdleCollector, releaseCompiledCode } from './isolateMemory'
import { releaseTranscriptWorkerCode } from './threadingWorkerClient'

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
  const onFrame = () => {
    collector.worked()
    if (released) {
      released = false
      unused = setTimeout(release, UNUSED_MS)
      unused.unref?.()
    } else unused.refresh()
  }
  renderer.on('frame', onFrame)
  renderer.once('destroy', () => {
    renderer.off('frame', onFrame)
    clearTimeout(unused)
  })
}
