import { useDistinctState } from '../../useDistinctState'
import { useEffect, useMemo } from 'react'
import type { Session } from '../../../../lib/types'
import type { PluginSessionRef } from '../../../../lib/plugins/bookmarks'
import type { PluginActivityControl } from '../../../../lib/plugins/activityControl'
import { interruptTuiSessionTurn, runTuiSessionAction } from '../../../../lib/tui/service'
import { sessionIdentityKey as sessionKey } from '../../../../lib/sessionIdentity'
import { useStableEvent } from '../../useStableEvent'
import type { SessionArrival } from '../workspace/shared'
import type { ComposerDraftSnapshot, NoticeTone } from '../types'

/** How long a drafted prompt waits for its session's composer before giving up. */
const DRAFT_WAIT_MS = 5000

export type ActivityControlContext = {
  sessions: readonly Session[]
  openTabSessions: readonly Session[]
  selectedSessionKeyRef: { readonly current: string | null }
  /** False when the session is open in another workspace, which finishes `next` once it is shown. */
  goToSession: (ref: PluginSessionRef, arrival: SessionArrival) => boolean
  runCommand: (id: string, session?: Session | null) => void
  composerTargetSession: Session | null | undefined
  composerTargetSessionIdentity: unknown
  composerTextareaRef: { readonly current: { readonly plainText: string } | null }
  composerDraftRef: { readonly current: string }
  applyComposerSnapshot: (snapshot: ComposerDraftSnapshot) => void
  setComposerActive: (active: boolean) => void
  showNotice: (tone: NoticeTone, text: string, durationMs?: number) => void
}

/** The `activity-control` service: what the Activity list may do to the app. */
export function useActivityControl(ctx: ActivityControlContext) {
  const [pending, setPending] = useDistinctState<{ key: string | null; text: string } | null>(null)
  const sessionFor = (ref: PluginSessionRef): Session => {
    const wanted = { sessionId: ref.sessionId, provider: ref.provider, providerInstanceId: ref.providerInstanceId } as Session
    const key = sessionKey(wanted)
    return [...ctx.sessions, ...ctx.openTabSessions].find((session) => sessionKey(session) === key) ?? wanted
  }
  const interrupt = useStableEvent(async (target: PluginSessionRef) => {
    await interruptTuiSessionTurn(sessionFor(target))
  })
  const stopTask = useStableEvent(async (target: PluginSessionRef, taskId: string) => {
    const result = await runTuiSessionAction(sessionFor(target), { action: 'stopTask', taskId, provider: target.provider })
    if (result.stopped !== true) throw new Error('No running task to stop (session not warm)')
  })
  const rerunChecks = useStableEvent(async (cwd: string, ids: readonly string[], version: string) => {
    await (await import('../../shell/proofService')).tuiProof.start(cwd, [...ids], version)
  })
  const draft = useStableEvent((target: PluginSessionRef | undefined, text: string) => {
    if (target && !ctx.goToSession(target, { next: { draft: text } })) return
    setPending({ key: target ? sessionKey(sessionFor(target)) : null, text })
  })
  const open = useStableEvent((commandId: string, target: PluginSessionRef | undefined) => {
    if (target && !ctx.goToSession(target, { next: { command: commandId } })) return
    ctx.runCommand(commandId, target ? sessionFor(target) : undefined)
  })
  // The rest of `draft` or `open`, begun in another workspace, now that this one shows the session.
  const resume = useStableEvent((session: Session, next: NonNullable<SessionArrival['next']>) => {
    if ('draft' in next) setPending({ key: sessionKey(session), text: next.draft })
    else ctx.runCommand(next.command, session)
  })
  // The text waits until the composer is that session's, so it can never land in another's draft.
  // This effect is declared after the draft restore, which has then already loaded the session's own draft.
  useEffect(() => {
    if (!pending) return
    const current = ctx.composerTargetSession
    if (pending.key && (!current || sessionKey(current) !== pending.key)) return
    setPending(null)
    if (pending.text) {
      const existing = ctx.composerTextareaRef.current?.plainText ?? ctx.composerDraftRef.current
      const next = existing ? `${existing}${existing.endsWith('\n') ? '\n' : '\n\n'}${pending.text}` : pending.text
      ctx.applyComposerSnapshot({ text: next, attachments: [], promptParts: [], cursorOffset: next.length })
      ctx.showNotice('info', 'Added to composer — review it, then send')
    }
    ctx.setComposerActive(true)
  }, [pending, ctx.composerTargetSession, ctx.composerTargetSessionIdentity])
  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(() => {
      setPending(null)
      ctx.showNotice('error', 'Could not open that session’s composer')
    }, DRAFT_WAIT_MS)
    return () => clearTimeout(timer)
  }, [pending])
  const control = useMemo<PluginActivityControl>(() => ({ interrupt, stopTask, rerunChecks, draft, open }), [interrupt, stopTask, rerunChecks, draft, open])
  return { control, resume }
}
