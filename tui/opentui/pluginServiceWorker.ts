import { answerServiceRequest, type ServiceReply, type ServiceRequest } from '../../lib/plugins/services/host'

const scope = globalThis as unknown as { onmessage: (event: MessageEvent<ServiceRequest>) => void; postMessage: (reply: ServiceReply) => void }
scope.onmessage = ({ data }) => {
  void answerServiceRequest(data, (reply) => scope.postMessage(reply))
}
