import { createHash } from 'node:crypto'
import { getSessionAdapter } from '../adapters/registry'
import { isAgentProvider } from '../provider'
import { listProviderInstances, withProviderInstance } from '../providerInstances'
import { rememberSessionInstances } from '../sessionInstances'
import { getRunningSession } from '../sessionRuntime'
import { sessionIdentityKey } from '../sessionIdentity'
import { readPluginSettingsFile } from '../plugins/settingsFile'
import type { SwitchRequest, SwitchResult } from '../plugins/handoff'
import { appendPart, conversationSession, latest, partFor, segments } from './store'
import { historyContext, portableRows, withoutHistory } from './history'

const switching = new Set<string>()
export async function switchProvider(request: SwitchRequest, signal?: AbortSignal): Promise<SwitchResult> {
  if (readPluginSettingsFile().disabled.includes('handoff')) throw new Error('Handoff is disabled.')
  const { source, destination } = request
  if (
    !source ||
    !isAgentProvider(source.provider) ||
    typeof source.sessionId !== 'string' ||
    !source.sessionId ||
    (source.providerInstanceId != null && typeof source.providerInstanceId !== 'string')
  )
    throw new Error('Select a session first.')
  const from = { provider: source.provider, providerInstanceId: source.providerInstanceId ?? source.provider, sessionId: source.sessionId }
  const instances = await listProviderInstances()
  if (!instances.some((i) => i.provider === from.provider && i.id === from.providerInstanceId)) throw new Error('Source account unavailable.')
  const key = sessionIdentityKey(from)
  if (switching.has(key)) throw new Error('A switch is already in progress.')
  if (destination) switching.add(key)
  try {
    const part = await partFor(from)
    const thread = part?.thread
    const chain = thread?.parts.map((p) => p.target.providerInstanceId ?? p.target.provider) ?? [from.providerInstanceId]
    if (part && !latest(part)) {
      if (destination) throw new Error('Open the latest session first.')
      return {
        cwd: part.thread.cwd,
        title: part.thread.title,
        conversationId: part.thread.id,
        revision: '',
        chain,
        providers: [],
        context: '',
        latest: conversationSession(part.thread),
      }
    }
    const idle = () => {
      signal?.throwIfAborted()
      if (getRunningSession(from.sessionId, from)) throw new Error('Wait for the current turn to finish before switching.')
    }
    idle()
    const history = part ? await segments(part) : []
    const { info, messages } = await withProviderInstance(from.providerInstanceId, from.provider, async () => {
      if (thread?.pending) return { info: conversationSession(thread), messages: [] }
      const adapter = await getSessionAdapter(from.provider)
      if (!adapter.readAllMessages) throw new Error('This provider has no readable history.')
      const [info, page] = await Promise.all([adapter.readSessionInfo?.(from.sessionId), adapter.readAllMessages(from.sessionId)])
      if (page.externalWriter) throw new Error('Close the external writer before switching.')
      return { info, messages: page.messages }
    })
    const cwd = thread?.cwd ?? info?.cwd
    if (!cwd) throw new Error('The session has no workspace directory.')
    const rows = portableRows(thread ? withoutHistory(messages, thread.id) : messages)
    const segment = { source: from, rows }
    if (!rows.length && !history.length) throw new Error('Send a message before switching providers.')
    const title = thread?.title || info?.customTitle || info?.summary || rows[0]?.text.slice(0, 100) || 'Conversation'
    const context = historyContext([...history, segment], thread?.id ?? 'preview')
    const revision = createHash('sha256')
      .update(JSON.stringify([chain, cwd, rows, context]))
      .digest('hex')
    const providers = instances.filter((i) => i.id !== from.providerInstanceId).map((i) => ({ id: i.id, label: i.displayName, provider: i.provider }))
    const preview = { cwd, title, conversationId: thread?.id, revision, providers, chain, context }
    if (!destination) return preview
    if (revision !== request.revision) throw new Error('The conversation changed. Reopen Switch provider to review it.')
    const to = instances.find((i) => i.id === destination && i.id !== from.providerInstanceId)
    if (!to) throw new Error('Choose a different enabled account.')
    const { createNewViewSession } = await import('../sessionBackend')
    idle()
    const created = await withProviderInstance(to.id, to.provider, () => createNewViewSession({ provider: to.provider, title, cwd }))
    if (created.provider !== to.provider || !created.sessionId || created.cwd !== cwd) throw new Error('The provider did not open the selected workspace.')
    const target = { provider: to.provider, providerInstanceId: to.id, sessionId: created.sessionId }
    idle()
    await appendPart(segment, target, { title, cwd, pending: created.isPending })
    rememberSessionInstances(to.provider, [target.sessionId], to.id)
    const linked = (await partFor(target))!
    return { ...preview, conversationId: linked.thread.id, opened: { ...conversationSession(linked.thread), providerDisplayName: to.displayName } }
  } finally {
    if (destination) switching.delete(key)
  }
}
