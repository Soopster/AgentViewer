// Which project folder each Claude session is in, so the SDK does not search for it.
//
// Asked about a session without its folder, the SDK looks through every project folder there is:
// with 1,100 of them that was ~2ms of CPU a question, several questions per open and per poll, and
// more than reading the transcripts. A listing or an earlier answer names the folder, and it is used
// once the SDK has found the session there. Anything else is searched for as before.
import { getSessionInfo } from '@anthropic-ai/claude-agent-sdk'
import { claudeSessionStoreOptions } from './claudeSessionStore'
import { currentProviderInstanceId } from './providerInstances'
import { registerProviderDiagnostics } from './providerDiagnostics'

type Info = Awaited<ReturnType<typeof getSessionInfo>>
/** `at`: the last write seen when it was named. `usable`: null until the SDK has been asked there. */
type Folder = { dir: string; at: number; usable: boolean | null }
const folders = new Map<string, Folder>()
// More than any listing, so a poll cannot push out what the reader is using.
const KEPT = 2_000
const keyOf = (sessionId: string) => `${currentProviderInstanceId('claude')}\n${sessionId}`

export function noteClaudeSessionFolder(session: { sessionId: string; cwd?: string; lastModified?: number }): void {
  if (!session.cwd) return
  const key = keyOf(session.sessionId),
    known = folders.get(key)
  // One found wanting stays so: a session whose folder is not the one it reports has moved.
  if (known?.dir === session.cwd) return
  folders.delete(key)
  folders.set(key, { dir: session.cwd, at: session.lastModified ?? 0, usable: null })
  if (folders.size > KEPT) folders.delete(folders.keys().next().value!)
}

/** SDK options for reading this session. */
export function claudeSessionOptions(sessionId: string): ReturnType<typeof claudeSessionStoreOptions> & { dir?: string } {
  const configured = claudeSessionStoreOptions()
  if (configured.sessionStore) return configured
  const folder = folders.get(keyOf(sessionId))
  return folder?.usable ? { dir: folder.dir } : {}
}

/** getSessionInfo, by the session's folder when it is known. Ask this first: it is what makes the options above cheap. */
export async function readClaudeSessionInfo(sessionId: string): Promise<Info> {
  const configured = claudeSessionStoreOptions()
  if (configured.sessionStore) return getSessionInfo(sessionId, configured)
  const folder = folders.get(keyOf(sessionId))
  if (folder && folder.usable !== false) {
    const info = await getSessionInfo(sessionId, { dir: folder.dir })
    // An older copy than the one that named the folder is not the session it named.
    folder.usable = info !== undefined && (folder.usable === true || info.lastModified >= folder.at)
    if (folder.usable) return info
  }
  const info = await getSessionInfo(sessionId)
  if (info) noteClaudeSessionFolder(info)
  return info
}

registerProviderDiagnostics('claude:folders', () => ({ sessions: folders.size }))
