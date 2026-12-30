import { sayEntryName } from '../../web/processEntry'
import { answerServiceRequest, type ServiceRequest } from './host'

// web.ts starts this twice: as a thread, only to learn which file the build made of it, and then that file as a process.
if (!sayEntryName(import.meta.url)) {
  process.on('message', (request: ServiceRequest) => {
    void answerServiceRequest(request, (reply) => {
      process.send?.(reply)
    })
  })
  process.on('disconnect', () => process.exit(0))
}
