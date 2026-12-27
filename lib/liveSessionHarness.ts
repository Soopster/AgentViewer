import { createHarnessSubscription } from './harnessSubscription'
import type { AgentProvider } from './types'

export type LiveSessionHarnessEvent =
  | { type: 'connected' }
  | { type: 'activity'; provider: AgentProvider; sessionId: string }
  | { type: 'turn-start'; provider: AgentProvider; sessionId: string }
  | { type: 'turn-end'; provider: AgentProvider; sessionId: string }
  | { type: 'recycled'; provider: AgentProvider; sessionId: string }

type Subscriber = {
  provider?: AgentProvider
  sessionId?: string
  push: (event: LiveSessionHarnessEvent) => void
}

class LiveSessionHarness {
  private subscribers = new Set<Subscriber>()

  subscribe(options: { provider?: AgentProvider; sessionId?: string } = {}): {
    events: AsyncGenerator<LiveSessionHarnessEvent>
    close: () => void
  } {
    const { push, events, close } = createHarnessSubscription<LiveSessionHarnessEvent>(() => this.subscribers.delete(subscriber))
    const subscriber: Subscriber = { provider: options.provider, sessionId: options.sessionId, push }
    this.subscribers.add(subscriber)
    subscriber.push({ type: 'connected' })

    return { events, close }
  }

  broadcast(event: LiveSessionHarnessEvent): void {
    for (const subscriber of this.subscribers) {
      if ('provider' in event && subscriber.provider && subscriber.provider !== event.provider) continue
      if ('sessionId' in event && subscriber.sessionId && subscriber.sessionId !== event.sessionId) continue
      subscriber.push(event)
    }
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __liveSessionHarness: LiveSessionHarness | undefined
}

function getHarness(): LiveSessionHarness {
  if (!globalThis.__liveSessionHarness) {
    globalThis.__liveSessionHarness = new LiveSessionHarness()
  }
  return globalThis.__liveSessionHarness
}

export function subscribeToLiveSessionEvents(options: { provider?: AgentProvider; sessionId?: string } = {}) {
  return getHarness().subscribe(options)
}

export function broadcastLiveSessionActivity(provider: AgentProvider, sessionId: string): void {
  getHarness().broadcast({ type: 'activity', provider, sessionId })
}

export function broadcastLiveSessionTurnStart(provider: AgentProvider, sessionId: string): void {
  getHarness().broadcast({ type: 'turn-start', provider, sessionId })
}

export function broadcastLiveSessionTurnEnd(provider: AgentProvider, sessionId: string): void {
  getHarness().broadcast({ type: 'turn-end', provider, sessionId })
}

export function broadcastLiveSessionRecycled(provider: AgentProvider, sessionId: string): void {
  getHarness().broadcast({ type: 'recycled', provider, sessionId })
}
