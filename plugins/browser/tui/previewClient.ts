import type { openPreview, Action } from '../../../lib/browser/preview'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'

type LocalTab = Awaited<ReturnType<typeof openPreview>>

// The loopback agent endpoint and the dev server both belong on the machine
// running the agent. In attach mode that machine may not be the TUI client.
export async function connectPreview(url: string, onClose: () => void) {
  if (!isRemoteAttached()) return (await import('../../../lib/browser/preview')).openPreview(url, onClose)
  const call = <T>(action: Action, id?: string) =>
    remoteJson<T>('/api/browser', {
      method: 'POST',
      body: JSON.stringify({ ...action, id }),
    })
  const { id } = await call<{ id: string }>({ op: 'open', url })
  let closed = false
  return {
    run: (action: Action) => call<Awaited<ReturnType<LocalTab['run']>>>(action, id),
    share: async () => (await call<{ prompt: string }>({ op: 'share' }, id)).prompt,
    take: () => call({ op: 'take' }, id),
    close() {
      if (closed) return
      closed = true
      onClose()
      void call({ op: 'close' }, id).catch(() => {})
    },
  }
}
