import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginApplicationModule, PluginSessionActivity } from '../../lib/plugins/application'
import type { GitSummary } from '../../lib/gitProvider'
import type { ProofSnapshot } from '../../lib/plugins/proof'
import { noteActiveSessions, createSessionIndex } from './retained'
import { endedTurns, noteEndedTurn, sessionContext, waitingDetail } from './sessionRows'
import { isPluginEnabled } from '../../lib/plugins/enablement'
import { REPO_SOURCE, repoActivities } from './insights/repo'
import { formatDuration, HEALTH_SOURCE, healthActivities } from './insights/health'
import { TEAM_SOURCE, teamActivities } from './insights/team'
import { APPROVALS_SOURCE, approvalActivities } from './insights/approvals'

// First sighting of a running turn, for hosts that cannot say when it began. Outside the activation,
// so a workspace switch does not restart every running turn's clock.
const firstSeen = new Map<string, number>()

const ENDED_NOTICE_MS = 6000
// Also outside the activation: a turn may end while the workspace is being switched.
let previous = new Map<string, PluginSessionActivity>()
let lastStarted = new Map<string, number>()
// Project state is read slowly and only while the app is in front; the answer is cached and re-derived on every snapshot.
// Outside the activation too: each workspace activates the island afresh, and a cache per activation re-read Git and
// Proof (a `bun` child) on every switch, killing the previous read mid-start. That is two process launches per switch,
// which on Windows block the render thread. A read is keyed by its cwd, so finishing after a switch is harmless.
const REPO_REFRESH_MS = 30_000
// One per directory: two workspaces in different repositories would otherwise evict each other on every switch.
const repoReads = new Map<string, { git: GitSummary | null; proof: ProofSnapshot | null; at: number }>()
const repoReading = new Set<string>()

export const application: PluginApplicationModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'dynamic-island',
  activate({ services, defer }) {
    const indexSessions = createSessionIndex()
    const feed = services.activity!
    const permissions = services.permissions!
    const repository = services.repository!
    // Turning the island off forgets its history, so turning it on replays nothing.
    defer(() => {
      if (!isPluginEnabled('dynamic-island')) {
        previous = new Map()
        lastStarted = new Map()
        endedTurns.clear()
        firstSeen.clear()
        repoReads.clear()
      }
    })
    defer(() => {
      feed.removeSource('sessions')
      feed.removeSource(APPROVALS_SOURCE)
      feed.removeSource(TEAM_SOURCE)
      feed.removeSource(HEALTH_SOURCE)
      feed.removeSource(REPO_SOURCE)
    })
    const refreshRepo = (cwd: string, at: number) => {
      repoReading.add(cwd)
      void Promise.all([repository.readGit(cwd).catch(() => null), repository.readProof(cwd).catch(() => null)])
        .then(([git, proof]) => {
          repoReads.delete(cwd)
          repoReads.set(cwd, { git, proof, at })
          if (repoReads.size > 8) repoReads.delete(repoReads.keys().next().value!)
        })
        .finally(() => {
          repoReading.delete(cwd)
        })
    }
    return {
      onSessionActivity(snapshot) {
        const { sessions, titles, targets } = indexSessions(snapshot)
        noteActiveSessions(
          snapshot.activity.keys(),
          new Map(
            [...(snapshot.waiting ?? [])].flatMap(([key, waiting]) =>
              snapshot.activity.get(key) === 'waiting' && waiting.tasks.length ? [[key, new Set(waiting.tasks.map((task) => task.id))] as const] : [],
            ),
          ),
        )
        const pending = snapshot.pending ?? new Map()
        // Replacing the source also resolves asks that were answered elsewhere.
        feed.replaceSource(APPROVALS_SOURCE, approvalActivities(pending, titles, targets, permissions, snapshot.now))
        if (snapshot.teams) feed.replaceSource(TEAM_SOURCE, teamActivities(snapshot.teams, titles, targets, snapshot.now))
        const cwd = snapshot.cwd ?? null
        if (!cwd) feed.removeSource(REPO_SOURCE)
        else {
          const repoRead = repoReads.get(cwd)
          if (!repoReading.has(cwd) && snapshot.focused !== false && (!repoRead || snapshot.now - repoRead.at >= REPO_REFRESH_MS))
            refreshRepo(cwd, snapshot.now)
          if (repoRead) {
            const selected = snapshot.selectedKey
            feed.replaceSource(
              REPO_SOURCE,
              repoActivities({
                cwd,
                git: repoRead.git,
                proof: repoRead.proof,
                now: snapshot.now,
                turnRunning: selected !== null && snapshot.activity.get(selected) === 'running',
                target: selected ? targets.get(selected) : undefined,
              }),
            )
          } else feed.removeSource(REPO_SOURCE)
        }
        for (const key of [...firstSeen.keys()]) if (snapshot.activity.get(key) !== 'running') firstSeen.delete(key)
        for (const [key, state] of snapshot.activity) if (state === 'running' && !firstSeen.has(key)) firstSeen.set(key, snapshot.now)
        feed.replaceSource(
          HEALTH_SOURCE,
          healthActivities(snapshot.activity, new Map([...firstSeen, ...(snapshot.started ?? [])]), titles, targets, snapshot.now),
        )
        for (const [key, status] of snapshot.activity) {
          endedTurns.delete(key)
          // A session waiting on a listed ask is that ask's row, not a second "Needs input".
          if (status === 'needs-input' && (pending.get(key)?.length ?? 0) > 0) {
            feed.remove(`session:${key}`)
            continue
          }
          const session = sessions.get(key)
          const began = snapshot.started?.get(key)
          const label =
            status === 'needs-input'
              ? 'Needs input'
              : status === 'waiting'
                ? waitingDetail(snapshot.waiting?.get(key))
                : began !== undefined && snapshot.now - began >= 60_000
                  ? `Running ${formatDuration(snapshot.now - began)}`
                  : 'Running'
          feed.publish({
            id: `session:${key}`,
            source: 'sessions',
            status,
            title: session?.title || 'Agent session',
            detail: [label, sessionContext(session)].filter(Boolean).join(' · '),
            target: session?.target,
            kind: 'session',
            context: { turn: status },
            // Dismissed per state, so a retitle does not revive it but needing input after running does.
            dismissKey: status,
          })
        }
        // The conversation in front of the person has been seen.
        const seen = snapshot.focused === false ? null : snapshot.selectedKey
        for (const [key, was] of previous) {
          if (snapshot.activity.has(key)) continue
          const began = snapshot.started?.get(key) ?? lastStarted.get(key)
          noteEndedTurn(key, {
            at: snapshot.now,
            ran: began === undefined ? undefined : snapshot.now - began,
            // An answered ask that leaves the registry is not a result waiting to be read.
            unread: was !== 'needs-input' && key !== seen,
          })
        }
        for (const [key, turn] of endedTurns) {
          if (turn.unread && key === seen) endedTurns.delete(key)
          if (!turn.unread && snapshot.now - turn.at >= ENDED_NOTICE_MS) endedTurns.delete(key)
          if (!endedTurns.has(key)) {
            feed.remove(`session:${key}`)
            continue
          }
          const session = sessions.get(key) ?? turn.session
          if (sessions.has(key)) turn.session = sessions.get(key)
          const label = turn.ran !== undefined && turn.ran >= 60_000 ? `Turn ended after ${formatDuration(turn.ran)}` : 'Turn ended'
          feed.publish({
            id: `session:${key}`,
            source: 'sessions',
            status: 'info',
            title: session?.title || 'Agent session',
            detail: [label, sessionContext(session)].filter(Boolean).join(' · '),
            target: session?.target,
            kind: 'session',
            context: { turn: 'ended', unread: turn.unread },
            updatedAt: turn.at,
            ...(turn.unread ? {} : { expiresAt: turn.at + ENDED_NOTICE_MS }),
            dismissKey: `ended:${turn.at}`,
          })
        }
        lastStarted = new Map(snapshot.started ?? [])
        previous = new Map(snapshot.activity)
      },
    }
  },
}
