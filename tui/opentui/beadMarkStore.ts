// Which sessions hold unfinished Beads issues, for the rail. Outside the root like
// teamAttentionStore: it polls quietly and commits only when a mark changes.
import { isPluginEnabled } from '../../lib/plugins/enablement'
import { sessionIdentityKey } from './sessionIdentity'
import { isRemoteAttached, remoteJson } from '../../lib/tui/remote'
import { beadMarkText, type BeadSessionMark } from '../../lib/beads/markText'

export type BeadMarks = ReadonlyMap<string, string>
const POLL_MS = 10_000
let marks: BeadMarks = new Map()
let signature = ''
const listeners = new Set<() => void>()

export const getBeadMarks = () => marks
export function subscribeBeadMarks(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export async function refreshBeadMarks(): Promise<void> {
  const read = async (): Promise<BeadSessionMark[]> => {
    if (!isPluginEnabled('beads')) return []
    if (isRemoteAttached()) return (await remoteJson<{ result: BeadSessionMark[] }>('/api/beads?marks=1')).result
    return (await import('../../lib/beads/marks')).readSessionMarks()
  }
  const found = await read().catch(() => null)
  if (!found) return
  const next = new Map(found.map((mark) => [sessionIdentityKey(mark as never), beadMarkText(mark.ids)]))
  const nextSignature = [...next]
    .map((entry) => entry.join('='))
    .sort()
    .join('|')
  if (nextSignature === signature) return
  signature = nextSignature
  marks = next
  for (const listener of listeners) listener()
}

export function startBeadMarkFeed(): () => void {
  void refreshBeadMarks()
  const timer = setInterval(() => {
    void refreshBeadMarks()
  }, POLL_MS)
  return () => clearInterval(timer)
}
