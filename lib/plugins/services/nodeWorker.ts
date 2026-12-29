import { fileURLToPath } from 'node:url'
import { parentPort } from 'node:worker_threads'
import { answerServiceRequest, type ServiceRequest } from './host'

// web.ts starts this twice: as a thread, only to learn which file the build made of it, and then that file as a process.
// In a Bun thread argv[1] is the main program, which would be started all over again.
if (parentPort) parentPort.postMessage(process.versions.bun ? fileURLToPath(import.meta.url) : process.argv[1])
else {
  process.on('message', (request: ServiceRequest) => { void answerServiceRequest(request, reply => { process.send?.(reply) }) })
  process.on('disconnect', () => process.exit(0))
}
