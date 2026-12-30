import { createHash } from 'node:crypto'
import { parseJsonObject } from '../oneShotLlm'
import { askModel, type ModelAsk } from '../plugins/modelService'
import { readPluginSettingsFile } from '../plugins/settingsFile'
import { listViewSessionMessages } from '../sessionReads'
import type { SessionMessage } from '../types'
import { FACTS_SYSTEM_PROMPT, parseFacts, transcriptEvidence, TRANSCRIPT_WINDOW } from './evidence'
import { FactsRefreshError, factsKey, type FactsSnapshot, type FactsTarget } from './model'

const MODEL_TIMEOUT_MS = 60_000
const CACHE_LIMIT = 64

export function createFactsService({
  read,
  ask,
  now = Date.now,
  timeout = () => AbortSignal.timeout(MODEL_TIMEOUT_MS),
}: {
  read: (target: FactsTarget) => Promise<SessionMessage[]>
  ask: ModelAsk
  now?: () => number
  timeout?: () => AbortSignal
}) {
  const cache = new Map<string, { fingerprint: string; snapshot: FactsSnapshot }>()
  const pending = new Map<string, Promise<FactsSnapshot>>()

  return function refresh(target: FactsTarget, force: boolean): Promise<FactsSnapshot> {
    const key = factsKey(target)
    const existing = pending.get(key)
    if (existing) return existing

    const request = (async () => {
      const messages = await read(target).catch(() => {
        throw new FactsRefreshError('transcript')
      })
      const evidence = transcriptEvidence(messages)
      const prompt = JSON.stringify(evidence)
      const fingerprint = createHash('sha256').update(prompt).digest('hex')
      const previous = cache.get(key)
      if (previous?.fingerprint === fingerprint && !force) {
        cache.delete(key)
        cache.set(key, previous)
        return previous.snapshot
      }

      let facts: FactsSnapshot['facts'] = []
      if (evidence.some((item) => item.role === 'assistant')) {
        const signal = timeout()
        let text: string
        try {
          text = await ask({ system: FACTS_SYSTEM_PROMPT, prompt, signal, model: 'claude-haiku-4-5' })
          signal.throwIfAborted()
        } catch (error) {
          if (signal.aborted) throw new FactsRefreshError('timeout')
          if (error instanceof Error && /not logged in|please run \/login/i.test(error.message)) {
            throw new FactsRefreshError('claude-auth')
          }
          throw error
        }
        facts = parseFacts(parseJsonObject(text), evidence)
      }
      const snapshot = { facts, updatedAt: now() }
      cache.delete(key)
      cache.set(key, { fingerprint, snapshot })
      if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!)
      return snapshot
    })().finally(() => pending.delete(key))
    pending.set(key, request)
    return request
  }
}

const refresh = createFactsService({
  read: ({ provider, providerInstanceId, sessionId }) =>
    listViewSessionMessages(sessionId, { limit: TRANSCRIPT_WINDOW, offset: 0, tail: true }, provider, providerInstanceId),
  ask: askModel,
})

export function refreshProjectFacts(target: FactsTarget, force: boolean): Promise<FactsSnapshot> {
  if (readPluginSettingsFile().disabled.includes('did-you-know')) {
    return Promise.reject(new Error('Did you know? is disabled'))
  }
  return refresh(target, force)
}
