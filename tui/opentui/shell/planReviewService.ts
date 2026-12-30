import type { PlanReviewService } from '../../../lib/plugins/planReview'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'
// Loaded on first use: the domain brings zod and yaml, which nothing needs at boot.
const native = async () => (await import('../../../lib/plan-review/service')).nativePlanReview
async function request<T>(action: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  if (action === 'read' || action === 'messages') {
    const params = new URLSearchParams({
      action,
      ...(body.cwd ? { cwd: String(body.cwd) } : {}),
      ...(body.target ? { target: JSON.stringify(body.target) } : {}),
    })
    return (await remoteJson<{ result: T }>(`/api/plan-review?${params}`, { signal })).result
  }
  return (
    await remoteJson<{ result: T }>('/api/plan-review', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, ...body }),
      signal,
    })
  ).result
}
export const tuiPlanReview: PlanReviewService = {
  read: async (cwd, target, signal) => (isRemoteAttached() ? request('read', { cwd, target }, signal) : (await native()).read(cwd, target, signal)),
  messages: async (target, signal) => (isRemoteAttached() ? request('messages', { target }, signal) : (await native()).messages(target, signal)),
  open: async (cwd, input, signal) => (isRemoteAttached() ? request('open', { cwd, input }, signal) : (await native()).open(cwd, input, signal)),
  mutate: async (cwd, input) => (isRemoteAttached() ? request('mutate', { cwd, input }) : (await native()).mutate(cwd, input)),
  reconcile: async (cwd, reviewId, deliveryId) =>
    isRemoteAttached() ? request('reconcile', { cwd, reviewId, deliveryId }) : (await native()).reconcile(cwd, reviewId, deliveryId),
  send: async (cwd, input) => (isRemoteAttached() ? request('send', { cwd, input }) : (await native()).send(cwd, input)),
}
