import { installSessionReadDelegate } from '../../lib/sessionReadDelegate'
import { readSessionInfoInWorker, readSessionMessagesInWorker } from './threadingWorkerClient'

/** Transcript reads made on the render thread are answered by the worker that already holds the transcript. */
export function installWorkerSessionReads(): void {
  installSessionReadDelegate({ readMessageWindow: readSessionMessagesInWorker, readInfo: readSessionInfoInWorker })
}
