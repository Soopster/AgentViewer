// The worker's side: answers calls to the services in table.ts, one message each.
import { applyPluginSettings } from '../enablement'
import { readPluginSettingsFile } from '../settingsFile'
import { services, type PluginServices } from './table'

/** Stands in an argument list for the caller's AbortSignal. */
export type SignalArgument = { $abortSignal: true }
export type ServiceRequest = { id: number; service: keyof PluginServices; method: string; args: unknown[] } | { id: number; abort: true }
export type ServiceReply = { id: number; value: unknown } | { id: number; error: { name: string; message: string; code?: unknown } }

const running = new Map<number, AbortController>()
const isSignal = (value: unknown): value is SignalArgument => typeof value === 'object' && value !== null && '$abortSignal' in value

export async function answerServiceRequest(data: ServiceRequest, reply: (reply: ServiceReply) => void): Promise<void> {
  const { id } = data
  if ('abort' in data) {
    running.get(id)?.abort()
    return
  }
  const controller = new AbortController()
  running.set(id, controller)
  try {
    applyPluginSettings(readPluginSettingsFile())
    const service = (await services[data.service]()) as unknown as Record<string, (...args: unknown[]) => unknown>
    reply({ id, value: await service[data.method]!(...data.args.map((arg) => (isSignal(arg) ? controller.signal : arg))) })
  } catch (error) {
    const { name, message, code } = error instanceof Error ? (error as Error & { code?: unknown }) : { name: 'Error', message: String(error), code: undefined }
    reply({ id, error: { name, message, ...(code === undefined ? {} : { code }) } })
  } finally {
    running.delete(id)
  }
}
