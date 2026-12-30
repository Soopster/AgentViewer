// Runs a project's turns. Which process may run a session matters: running turns and approvals live
// in one process's memory, so the process that ran a session last keeps it while it is alive, and
// anyone may take over once it is gone. Every start is claimed under the store's lock, so two
// processes that both see work waiting cannot both begin it.
import type { SessionMessage } from '../types'
import { PROJECT_CONTEXT_TAG, REPORTS_MESSAGE, coordinatorContext, threadContext } from './context'
import { conversationText } from './conversation'
import {
  REPORT_MAX_CHARS,
  threadGroup,
  type Project,
  type ProjectAgentChoice,
  type ProjectAnswer,
  type ProjectAsk,
  type ProjectReport,
  type ProjectSessionRef,
  type ProjectThread,
  type ProjectTurn,
  type ProjectWorktree,
} from './model'
import { filesDirectory, listFiles, memoryDirectory, readMemoryIndex } from './memory'
import { hostAlive, restartCoordinator, restartThread, retargetSchedules, watchPullRequest } from './service'
import { anyProjects, listProjects, projectForSession, readProject, updateProject } from './store'
import { createThreadWorktree, runSetupCommand } from './worktrees'

export const REPORT_SETTLE_MS = 2_500
/** How long the settled-turn hook has before the runner records the end itself. */
const SETTLE_FALLBACK_MS = 4_000
export const AUTO_WAKE_MAX = 20
const TICK_MS = 1_500
const PR_REFRESH_MS = 60_000
/** A turn this process claimed but that never registered is over after this long. */
const LOST_TURN_MS = 30_000
/** How long a report waits for work its turn left running, and how long that work is believed without news. */
const BACKGROUND_HOLD_MS = 5 * 60_000
const BACKGROUND_MAX_MS = 60 * 60_000
/** What providers say when a conversation no longer fits its model. */
const CONTEXT_FULL =
  /prompt is too long|input is too long|context[ _-]?(?:window|length|limit)|contextWindowExceeded|ran out of (?:room|context)|maximum context/i
const CONTINUE_MESSAGE = 'The usage limit has reset. Continue where you left off.'

type RunningTurn = { sessionId: string; provider: string; asks: ProjectAsk[] }
const ASK_TEXT_MAX = 8_000
export type ProjectHostDeps = {
  createSession: (agent: ProjectAgentChoice, cwd: string, title: string) => Promise<{ session: ProjectSessionRef; isPending: boolean }>
  /** Resolves when the turn has ended, with why it failed or null. */
  runTurn: (session: ProjectSessionRef, body: Record<string, unknown>) => Promise<string | null>
  interrupt: (session: ProjectSessionRef) => Promise<void>
  /** Throws when the provider did not take it: the ask changed, was answered elsewhere, or is gone. */
  answer: (session: ProjectSessionRef, answer: ProjectAnswer) => Promise<void>
  running: () => Promise<RunningTurn[]>
  readMessages: (session: ProjectSessionRef, limit: number) => Promise<SessionMessage[]>
  setTitle: (session: ProjectSessionRef, title: string) => Promise<void>
  /** Null when the folder cannot have one. */
  createWorktree: (repoRoot: string, title: string, base?: string) => Promise<ProjectWorktree | null>
  removeWorktree: (worktree: ProjectWorktree) => Promise<void>
  /** Why it failed, or null. */
  runSetup: (command: string, worktree: ProjectWorktree, signal: AbortSignal) => Promise<string | null>
  readPullRequest: (cwd: string, number: number, repo: string) => Promise<{ state: string; approved: boolean; autoMerge: boolean; queued?: boolean }>
  linkPullRequest: (session: ProjectSessionRef, pr: { url: string; number: number; repo: string }, cwd: string) => Promise<void>
  /** When this account's exhausted limit resets, if the provider says. */
  limitResetsAt: (session: ProjectSessionRef, error: string) => Promise<number | null>
  notify: (session: ProjectSessionRef, title: string, detail: string) => Promise<void>
  /** Work the session's last turn left running, and when that was seen. Null when the provider says nothing. */
  background: (session: ProjectSessionRef) => Promise<{ at: number; live: boolean } | null>
}

const inInstance = async <T>(ref: { provider: string; providerInstanceId?: string }, run: () => Promise<T>): Promise<T> =>
  ref.providerInstanceId ? (await import('../providerInstances')).withProviderInstance(ref.providerInstanceId, ref.provider as never, run) : run()

/** What a waiting turn asks. One no reader understands still says that something waits. */
async function pendingAsks(item: {
  sessionId: string
  provider: ProjectSessionRef['provider']
  pendingPermissions: Record<string, unknown>[]
  pendingPrompts: Record<string, unknown>[]
}): Promise<ProjectAsk[]> {
  const raw = [...item.pendingPermissions, ...item.pendingPrompts]
  if (!raw.length) return []
  const [{ extractPendingPermissions }, { coordinatorPermissionToken }] = await Promise.all([
    import('../permissions'),
    import('../coordinatorNativePermission'),
  ])
  const clip = (text: string | undefined) =>
    text && (text.length > ASK_TEXT_MAX ? `${text.slice(0, ASK_TEXT_MAX)}\n…(cut; open the session for all of it)` : text)
  const seen = new Set<string>()
  const asks = extractPendingPermissions(raw, item)
    .filter((ask) => !seen.has(ask.id) && seen.add(ask.id))
    .map((ask): ProjectAsk => ({
      id: ask.id,
      token: coordinatorPermissionToken(ask),
      title: ask.title,
      always: ask.canApproveAlways !== false && !ask.plan && !ask.questions?.length,
      ...Object.fromEntries(
        Object.entries({
          detail: clip(ask.reason ?? ask.detail),
          command: clip(ask.command),
          diff: clip(ask.diff),
          plan: clip(ask.plan),
          questions: ask.questions?.length ? ask.questions : undefined,
        }).filter(([, value]) => value),
      ),
      ...(ask.defaultToDeny ? { careful: true } : {}),
      // An answer waits in a file until this process takes it, which is no place for a secret.
      ...(ask.elicitation?.mode === 'url' || ask.questions?.some((question) => question.secret || question.externalUrl) ? { inChat: true } : {}),
    }))
  return asks.length ? asks : [{ id: 'unknown', token: '', title: 'It needs an answer', inChat: true }]
}

const nativeDeps: ProjectHostDeps = {
  createSession: (agent, cwd, title) =>
    inInstance(agent, async () => {
      const created = await (await import('../sessionBackend')).createNewViewSession({ provider: agent.provider, cwd, title })
      return {
        session: {
          provider: agent.provider,
          sessionId: created.sessionId,
          ...(agent.providerInstanceId ? { providerInstanceId: agent.providerInstanceId } : {}),
        },
        isPending: created.isPending,
      }
    }),
  runTurn: (session, body) =>
    inInstance(session, async () => {
      const result = await (await import('../schedules/engine')).promptSessionUnattended(session.provider, session.sessionId, body)
      return result.outcome === 'ok' ? null : (result.error ?? 'The turn failed')
    }),
  background: async (session) => {
    const seen = (await import('../sessionRuntime')).readWaitingSessionObservation(session.sessionId, session)
    return seen ? { at: seen.updatedAt, live: seen.backgroundTasks.some((task) => task.status === 'running' || task.status === 'pending') } : null
  },
  interrupt: async (session) => {
    await (await import('../sessionBackend')).interruptViewSession(session.sessionId)
  },
  running: async () =>
    Promise.all(
      (await import('../sessionActivity'))
        .listViewRunningSessions()
        .map(async (item) => ({ sessionId: item.sessionId, provider: item.provider, asks: await pendingAsks(item) })),
    ),
  readMessages: (session, limit) =>
    inInstance(session, async () =>
      (await import('../sessionReads')).listViewSessionMessages(session.sessionId, { limit, offset: 0, tail: true }, session.provider),
    ),
  setTitle: (session, title) =>
    inInstance(session, async () => (await import('../sessionReads')).patchViewSession(session.sessionId, { title }, session.provider)),
  answer: async (session, answer) => {
    const [{ extractPendingPermissions }, { coordinatorPermissionToken, validateCoordinatorNativeAnswer }, backend] = await Promise.all([
      import('../permissions'),
      import('../coordinatorNativePermission'),
      import('../sessionBackend'),
    ])
    const live = backend.readViewSessionRunning(session.sessionId)
    const permission = extractPendingPermissions([...live.pendingPermissions, ...live.pendingPrompts], session).find((item) => item.id === answer.ask)
    if (!permission || coordinatorPermissionToken(permission) !== answer.token) throw new Error('It changed or was answered elsewhere')
    validateCoordinatorNativeAnswer(permission, answer)
    // A subagent asks from a session of its own, and only that one can be answered.
    const result = await backend.runViewSessionAction({
      sessionId: permission.sessionId ?? session.sessionId,
      provider: session.provider,
      body: {
        action: answer.answers ? 'respondQuestion' : 'respondPermission',
        permissionId: permission.id,
        expectedPermissionToken: answer.token,
        ...(answer.answers ? { answers: answer.answers } : { response: answer.response }),
      },
    })
    if (result.ok === false) throw new Error('The provider did not take the answer')
  },
  createWorktree: createThreadWorktree,
  runSetup: runSetupCommand,
  removeWorktree: async (worktree) => {
    const { listWorktreeTasks, removeWorktreeTask } = await import('../worktreeTasks')
    const task = (await listWorktreeTasks(worktree.repoRoot)).find((item) => item.branch === worktree.branch)
    if (task && task.dirtyFiles === 0 && task.aheadCommits === 0) await removeWorktreeTask(task)
  },
  readPullRequest: async (cwd, number, repo) => {
    const pr = await (await import('../github/prs')).fetchGithubPr(cwd, number, repo)
    return { state: pr.state, approved: pr.reviewDecision === 'APPROVED', autoMerge: pr.autoMerge === true, queued: pr.inMergeQueue === true }
  },
  linkPullRequest: async (session, pr, cwd) => {
    const [{ updateSessionInboxState }, { findPrWatch, startPrWatch }] = await Promise.all([import('../sessionInbox'), import('../github/watchStore')])
    const linkedPr = { ...pr, cwd, state: 'OPEN' }
    const target = {
      provider: session.provider,
      sessionId: session.sessionId,
      ...(session.providerInstanceId ? { providerInstanceId: session.providerInstanceId } : {}),
    }
    await updateSessionInboxState({ ...target, action: 'auto-link-pr', linkedPr } as never)
    if (!findPrWatch(target as never)) startPrWatch(target as never, linkedPr, cwd)
  },
  limitResetsAt: async (session, error) => {
    if (session.provider !== 'claude') return null
    if ((await import('../claudeUsageLimits')).classifyClaudeUsageMessage(error) !== 'limit-reached') return null
    const limits = await (
      await import('../claudePlanLimits')
    )
      .readClaudePlanLimits(session.sessionId, session.providerInstanceId ?? 'default')
      .catch(() => null)
    const resets = (limits?.windows ?? []).filter((window) => window.utilization >= 99 && window.resetsAt).map((window) => window.resetsAt!)
    return resets.length ? Math.max(...resets) : null
  },
  notify: async (session, title, detail) => {
    ;(await import('../brumbyAttention')).postBrumbyAttention({ ...session, title, detail })
  },
}

let deps = nativeDeps
export function setProjectHostDepsForTest(next: Partial<ProjectHostDeps> | null): void {
  deps = next ? { ...nativeDeps, ...next } : nativeDeps
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500)
const runningTurn = (now: number): ProjectTurn => ({ state: 'running', hostPid: process.pid, at: now })
/** This process may start a turn here: it ran the last one, or whoever did is gone. */
const mayRun = (turn: ProjectTurn) => turn.hostPid === process.pid || !hostAlive(turn.hostPid)
const busy = (turn: ProjectTurn) => turn.state === 'running' && hostAlive(turn.hostPid)

/** Claims work under the lock, so `ready` is judged against what the file says now. */
async function claim(id: string, take: (project: Project) => boolean): Promise<Project | null> {
  let taken = false
  const project = await updateProject(id, (value) => {
    taken = value.status === 'active' && take(value)
    return taken ? undefined : false
  })
  return taken ? project : null
}

const changeThread = (id: string, threadId: string, change: (thread: ProjectThread, project: Project) => void) =>
  updateProject(id, (project) => {
    const thread = project.threads.find((item) => item.id === threadId)
    if (!thread) return false
    change(thread, project)
  })

const turnBody = (agent: ProjectAgentChoice & { permissionMode?: string }, cwd: string, text: string, isPending: boolean): Record<string, unknown> => ({
  message: text,
  cwd,
  // Without this these providers allow every tool call unasked, plugins included. The composer's own rule.
  ...(agent.provider === 'copilot' || (agent.provider === 'claude' && !['bypassPermissions', 'plan'].includes(agent.permissionMode ?? ''))
    ? { manualPermissions: true }
    : {}),
  ...(isPending ? { isPendingSession: true } : {}),
  ...(agent.model ? { model: agent.model } : {}),
  ...(agent.effort ? { effort: agent.effort } : {}),
  // Claude's own vocabulary; another provider would read the same word as something else.
  ...(agent.permissionMode && agent.provider === 'claude' ? { permissionMode: agent.permissionMode } : {}),
})

/** Setup commands under way here, so a thread can be stopped before it has a session. */
const setups = new Map<string, AbortController>()

async function runThread(project: Project, thread: ProjectThread, texts: string[]): Promise<void> {
  let failure: string | null = null
  let session = thread.session
  try {
    let isPending = false
    if (!session) {
      let { cwd } = thread,
        worktree = thread.worktree
      let made = false
      if (worktree && !worktree.path) {
        const created = await deps.createWorktree(worktree.repoRoot, thread.title, worktree.base)
        // Nothing to branch from: it works in the folder itself.
        cwd = created?.path ?? worktree.repoRoot
        worktree = created ? { ...created, ...(project.setupCommand ? { unprepared: true } : {}) } : undefined
        made = created !== null
      }
      if (worktree?.unprepared) {
        const recorded = worktree
        // Kept from here on, so another try goes on in the same worktree.
        await changeThread(project.id, thread.id, (value) => {
          value.cwd = cwd
          value.worktree = recorded
        })
        made = false
        if (project.setupCommand) {
          const key = `${project.id}:${thread.id}`,
            stop = new AbortController()
          setups.set(key, stop)
          const failed = await deps.runSetup(project.setupCommand, recorded, stop.signal).finally(() => setups.delete(key))
          if (failed) throw new Error(`${failed}\nFix it in Settings, then message this thread to try again.`)
        }
        const { unprepared: _done, ...ready } = recorded
        worktree = ready
      }
      try {
        const created = await deps.createSession(thread.agent, cwd, thread.title)
        ;({ isPending } = created)
        session = created.session
      } catch (error) {
        if (worktree && made) await deps.removeWorktree(worktree).catch(() => {})
        throw error
      }
      // Recorded before the turn is sent: the turn's own hook looks the session up here.
      await changeThread(project.id, thread.id, (value) => {
        value.session = session
        value.cwd = cwd
        if (worktree) value.worktree = worktree
        else delete value.worktree
      })
      // A restarted thread's pull request is followed from its new session.
      if (thread.pr?.state === 'OPEN' && !thread.unwatched) await deps.linkPullRequest(session, thread.pr, cwd).catch(() => {})
      thread = { ...thread, cwd, session }
    }
    failure = await deps.runTurn(session!, {
      ...turnBody(thread.agent, thread.cwd, texts.join('\n\n'), isPending),
      ...(thread.added?.length && thread.agent.provider === 'claude' ? { additionalDirectories: thread.added.map((item) => item.path) } : {}),
    })
  } catch (error) {
    failure = message(error)
  }
  await finish(project.id, thread.id, session, failure)
}

async function runCoordinator(project: Project, texts: string[]): Promise<void> {
  const { coordinator } = project
  let failure: string | null = null
  let session = coordinator.session
  try {
    let isPending = false
    if (!session) {
      ;({ session, isPending } = await deps.createSession(coordinator, coordinator.cwd, `${project.name} · coordinator`))
      await retargetSchedules(
        await updateProject(project.id, (value) => {
          value.coordinator.session = session
        }),
      ).catch(() => {})
    }
    failure = await deps.runTurn(session, turnBody(coordinator, coordinator.cwd, texts.join('\n\n'), isPending))
  } catch (error) {
    failure = message(error)
  }
  await finish(project.id, null, session, failure)
}

/** The settled-turn hook records an ordinary end; this covers a failure, and a hook that never came. */
async function finish(projectId: string, threadId: string | null, session: ProjectSessionRef | null, failure: string | null): Promise<void> {
  if (failure !== null) {
    const continueAt = session ? await deps.limitResetsAt(session, failure).catch(() => null) : null
    await settle(projectId, threadId, { error: failure, continueAt })
    return
  }
  if (!session) return
  const target = session
  const startedAt = async () => {
    const found = await projectForSession(target.sessionId)
    const turn = found && (found.thread ?? found.project.coordinator).turn
    return turn?.state === 'running' ? turn.at : null
  }
  const at = await startedAt()
  if (at === null) return
  // Only the turn that just ended: a follow-up may have started before this fires.
  const timer = setTimeout(() => {
    void startedAt()
      .then((now) => (now === at ? settleSession(target) : undefined))
      .catch(() => {})
  }, SETTLE_FALLBACK_MS)
  timer.unref?.()
}

type Settlement = { error?: string; reply?: string; pr?: { url: string; number: number; repo: string } | null; continueAt?: number | null; background?: number }

/** Records the end of a turn once. A second account of the same turn changes nothing. */
async function settle(projectId: string, threadId: string | null, outcome: Settlement, now = Date.now()): Promise<boolean> {
  let recorded = false
  let note: { session: ProjectSessionRef; title: string; detail: string } | null = null
  let renewed: ProjectThread | null = null
  await updateProject(
    projectId,
    (project) => {
      const owner = threadId ? project.threads.find((item) => item.id === threadId) : project.coordinator
      if (!owner || owner.turn.state !== 'running' || owner.turn.hostPid !== process.pid) return false
      recorded = true
      // A full conversation cannot take another message; a new one, told how this ended, can. Once, or it could go round for ever.
      const full = threadId ? project.threads.find((item) => item.id === threadId)! : null
      if (full?.session && !full.renewed && !full.restart && !owner.turn.stopped && outcome.error && !outcome.continueAt && CONTEXT_FULL.test(outcome.error)) {
        delete full.stopRequested
        delete full.answers
        restartThread(full, now)
        full.renewed = true
        renewed = { ...full, session: full.previous ?? null }
        return
      }
      // A turn a person is having with it tells them nothing new.
      const speaks = threadId ? project.alerts === 'turns' : project.autoWakes > 0
      // A thread that never got a session is spoken for by its coordinator.
      const speaker = owner.session ?? project.coordinator.session
      if (speaker && !owner.turn.stopped && project.alerts !== 'off' && (outcome.error || speaks))
        note = {
          session: speaker,
          title: `${project.name}: ${threadId ? `${(owner as ProjectThread).title} ` : 'the coordinator '}${outcome.error ? 'stopped with an error' : threadId ? 'finished' : 'has an update'}`,
          detail: (outcome.error ?? outcome.reply ?? '').slice(0, 600),
        }
      if (owner.turn.stopped)
        outcome = { ...outcome, error: undefined, continueAt: null, background: undefined, reply: 'Stopped before it finished, on request.' }
      const reply = outcome.reply?.trim() ?? ''
      owner.turn = {
        state: outcome.error ? 'failed' : 'done',
        hostPid: process.pid,
        at: now,
        ...(outcome.error ? { error: outcome.error } : {}),
        ...(!outcome.error && reply.endsWith('?') ? { asked: true } : {}),
        ...(!outcome.error && outcome.background ? { background: outcome.background } : {}),
      }
      delete owner.stopRequested
      delete owner.answers
      if (reply) owner.lastReply = reply.slice(0, REPORT_MAX_CHARS)
      if (outcome.continueAt && project.continueOnLimitReset) {
        owner.continueAt = outcome.continueAt
        owner.turn.error = `Usage limit reached; it continues by itself after ${new Date(outcome.continueAt).toLocaleString()}`
      }
      if (!threadId) {
        if (project.coordinator.restart) restartCoordinator(project)
        return
      }
      const thread = owner as ProjectThread
      thread.activeAt = now
      if (!outcome.error) delete thread.renewed
      if (thread.restart) {
        restartThread(thread, now)
        return
      }
      if (outcome.pr && thread.pr?.url !== outcome.pr.url) thread.pr = { ...outcome.pr, state: 'OPEN', approved: false, autoMerge: false }
      const text = (outcome.error ? thread.turn.error! : reply || 'The turn ended without a reply.').slice(0, REPORT_MAX_CHARS)
      const report: ProjectReport = {
        threadId,
        at: now,
        text,
        ...(outcome.error ? { failed: true } : {}),
        ...(thread.turn.background ? { holdUntil: now + BACKGROUND_HOLD_MS } : {}),
      }
      project.reports = [...project.reports.filter((item) => item.threadId !== threadId), report]
    },
    now,
  )
  if (renewed) await watchPullRequest(renewed, false).catch(() => {})
  if (note) {
    const { session, title, detail } = note as { session: ProjectSessionRef; title: string; detail: string }
    await deps.notify(session, title, detail).catch(() => {})
  }
  return recorded
}

/** After any turn of a project session, however it was started: a person typing in a thread reports too. */
export async function settleSession(session: ProjectSessionRef, read?: (limit: number) => Promise<SessionMessage[]>): Promise<void> {
  const found = await projectForSession(session.sessionId)
  const turn = found && (found.thread ?? found.project.coordinator).turn
  if (!found || turn?.state !== 'running' || turn.hostPid !== process.pid) return
  const { project, thread } = found
  const messages = await (read ? read(200) : deps.readMessages(session, 200)).catch(() => [] as SessionMessage[])
  const [{ lastAssistantText }, { buildThreadedMessages }, { findSessionPullRequest }, { compactedSince }] = await Promise.all([
    import('../sessionGoals'),
    import('../threading'),
    import('../github/sessionPr'),
    import('../beads/session'),
  ])
  // The instructions may not have survived a compaction, so the next turn repeats them.
  const told = instructed.get(session.sessionId)
  if (told && compactedSince(messages, told.at)) instructed.delete(session.sessionId)
  const pr = thread ? findSessionPullRequest(buildThreadedMessages(messages)) : null
  const reply = lastAssistantText(messages)
  // Claude can answer a spent limit with an ordinary-looking reply rather than a failed turn.
  const continueAt = reply.length < 500 ? await deps.limitResetsAt(session, reply).catch(() => null) : null
  const left = await deps.background(session).catch(() => null)
  const full = reply.length < 200 && /^\s*(?:API Error[^\n]*)?prompt is too long/i.test(reply)
  if (
    !(await settle(
      project.id,
      thread?.id ?? null,
      continueAt ? { error: reply, continueAt } : full ? { error: reply } : { reply, pr, ...(thread && left?.live ? { background: left.at } : {}) },
    ))
  )
    return
  if (thread && pr && thread.pr?.url !== pr.url && !thread.unwatched) await deps.linkPullRequest(session, pr, thread.cwd).catch(() => {})
  // Some providers have nothing to rename until the first turn has been written.
  const owner = thread ?? project.coordinator
  if (!owner.titled) {
    const titled = await deps.setTitle(session, thread?.title ?? `${project.name} · coordinator`).then(
      () => true,
      () => false,
    )
    if (titled)
      await updateProject(project.id, (value) => {
        const item = thread ? value.threads.find((entry) => entry.id === thread.id) : value.coordinator
        if (!item) return false
        item.titled = true
      })
  }
}

// ── Hooks ─────────────────────────────────────────────────────────────────────

/** What each session was last told in full, and when. */
const instructed = new Map<string, { signature: string; at: number }>()

/** A project session's turn is about to start: mark it running here and say what the agent needs to know. */
export async function beginProjectTurn(
  session: ProjectSessionRef,
  text: string,
  now = Date.now(),
): Promise<{ context: string | null } | { block: string } | null> {
  const found = await projectForSession(session.sessionId)
  if (!found) return null
  const { project, thread } = found
  if (project.status !== 'active') return { block: `The project "${project.name}" is ${project.status}. Resume it to send turns here.` }
  ensureProjectHost()
  // Other plugins may have added to the message before this runs.
  const automatic = text.startsWith(REPORTS_MESSAGE)
  let reports: ProjectReport[] = []
  await updateProject(
    project.id,
    (value) => {
      const owner = thread ? value.threads.find((item) => item.id === thread.id) : value.coordinator
      if (!owner) return false
      owner.turn = runningTurn(now)
      delete owner.continueAt
      delete owner.answers
      if (thread) {
        const item = owner as ProjectThread
        item.activeAt = now
        if (item.resolvedAt) {
          delete item.resolvedAt
          item.reopenedAt = now
        }
        return
      }
      if (!automatic) value.autoWakes = 0
      reports = value.reports
      value.reports = []
    },
    now,
  )
  if (/^\s*[/!]/.test(text) || text.includes(`<${PROJECT_CONTEXT_TAG} `)) return { context: null }
  const known = instructed.get(session.sessionId)
  const signature = JSON.stringify([project.goal, project.instructions, project.repositories, project.folders])
  const full = known?.signature !== signature
  if (full) instructed.set(session.sessionId, { signature, at: now })
  if (instructed.size > 500) instructed.delete(instructed.keys().next().value!)
  const { previous } = thread ?? project.coordinator
  let handover = ''
  if (previous && full) {
    handover = await conversationText(previous, 8_000, deps.readMessages).catch(() => '')
    await updateProject(project.id, (value) => {
      const owner = ownerOf(value, thread?.id ?? null)
      if (!owner) return false
      delete owner.previous
    })
  }
  const input = {
    handover,
    project,
    thread,
    session,
    full,
    reports,
    now,
    hostAlive,
    memoryIndex: full ? await readMemoryIndex(project.id) : '',
    paths: {
      memory: memoryDirectory(project.id),
      files: filesDirectory(project.id),
      attached: full ? (await listFiles(project.id)).map((item) => item.name) : [],
    },
  }
  return { context: thread ? threadContext(input) : coordinatorContext(input) }
}

// ── The loop ──────────────────────────────────────────────────────────────────

const inHand = new Set<string>()
/** One runner per session in this process; `inHand` also says a claimed turn is still being started. */
function start(key: string, run: () => Promise<void>): void {
  inHand.add(key)
  void run()
    .catch((error) => console.error('[projects]', message(error)))
    .finally(() => inHand.delete(key))
}

const ownerOf = (project: Project, threadId: string | null) => (threadId ? project.threads.find((entry) => entry.id === threadId) : project.coordinator)

/** A command or subagent a turn left running can start another turn with nobody's message. Its reply is the report that counts. */
async function followBackground(project: Project, now: number): Promise<void> {
  for (const thread of project.threads) {
    const { session, turn } = thread
    if (turn.state !== 'done' || !turn.background || turn.hostPid !== process.pid || !session) continue
    const seen = await deps.background(session).catch(() => null)
    const over = !seen || now - turn.at > BACKGROUND_MAX_MS
    // The transcript is written just after the provider says it stopped.
    if (!over && (seen.at === turn.background || now - seen.at < REPORT_SETTLE_MS)) continue
    const messages = await deps.readMessages(session, 200).catch(() => [] as SessionMessage[])
    const [{ lastAssistantText }, { buildThreadedMessages }, { findSessionPullRequest }] = await Promise.all([
      import('../sessionGoals'),
      import('../threading'),
      import('../github/sessionPr'),
    ])
    const reply = lastAssistantText(messages).trim().slice(0, REPORT_MAX_CHARS),
      pr = findSessionPullRequest(buildThreadedMessages(messages))
    let linked = false
    await changeThread(project.id, thread.id, (value, owner) => {
      if (value.turn.state !== 'done' || value.turn.at !== turn.at) return
      if (over || !seen.live) delete value.turn.background
      else value.turn.background = seen.at
      const report = owner.reports.find((item) => item.threadId === value.id)
      if (report && !value.turn.background) delete report.holdUntil
      if (pr && value.pr?.url !== pr.url) {
        value.pr = { ...pr, state: 'OPEN', approved: false, autoMerge: false }
        linked = !value.unwatched
      }
      if (!reply || reply === value.lastReply) return
      Object.assign(value, { lastReply: reply, activeAt: now })
      value.turn.at = now
      if (reply.endsWith('?')) value.turn.asked = true
      else delete value.turn.asked
      owner.reports = [
        ...owner.reports.filter((item) => item !== report),
        { threadId: value.id, at: now, text: reply, ...(value.turn.background ? { holdUntil: now + BACKGROUND_HOLD_MS } : {}) },
      ]
    })
    if (linked) await deps.linkPullRequest(session, pr!, thread.cwd).catch(() => {})
  }
}

async function followOwnTurns(project: Project, running: RunningTurn[], now: number): Promise<void> {
  for (const [threadId, owner] of [[null, project.coordinator], ...project.threads.map((thread) => [thread.id, thread] as const)] as const) {
    if (owner.turn.state !== 'running' || owner.turn.hostPid !== process.pid) continue
    if (!owner.session) {
      const setup = owner.stopRequested ? setups.get(`${project.id}:${threadId}`) : undefined
      if (setup) {
        await updateProject(project.id, (value) => {
          const item = ownerOf(value, threadId)
          if (!item) return false
          delete item.stopRequested
          item.turn.stopped = true
        })
        setup.abort()
      }
      continue
    }
    const session = owner.session
    const live = running.find((item) => item.sessionId === session.sessionId && item.provider === session.provider)
    if (owner.stopRequested && live) {
      await deps.interrupt(session).catch(() => {})
      await updateProject(project.id, (value) => {
        const item = ownerOf(value, threadId)
        if (!item) return false
        delete item.stopRequested
        item.turn.stopped = true
      })
    }
    for (const answer of live ? (owner.answers ?? []) : []) {
      const failure = await deps.answer(session, answer).then(
        () => null,
        (error) => message(error),
      )
      await updateProject(project.id, (value) => {
        const item = ownerOf(value, threadId)
        if (!item?.answers) return false
        item.answers = item.answers.filter((entry) => entry.ask !== answer.ask)
        if (!item.answers.length) delete item.answers
        if (failure) item.turn.answerError = failure
      })
    }
    if (!live && !inHand.has(`${project.id}:${threadId}`) && now - owner.turn.at > LOST_TURN_MS) {
      await settleSession(session)
      continue
    }
    // An answer just given may still be listed as waiting; the next pass settles it.
    const asks = live?.asks.filter((ask) => !owner.answers?.some((answer) => answer.ask === ask.id)) ?? []
    if (JSON.stringify(asks) !== JSON.stringify(owner.turn.asks ?? [])) {
      await updateProject(project.id, (value) => {
        const item = ownerOf(value, threadId)
        if (item?.turn.state !== 'running') return false
        if (asks.length) Object.assign(item.turn, { needsInput: true, asks })
        else {
          delete item.turn.needsInput
          delete item.turn.asks
        }
      })
    }
  }
}

const threadReady = (project: Project, thread: ProjectThread, now: number) =>
  !busy(thread.turn) &&
  // A thread not yet started belongs beside its coordinator, whose process can show its approvals.
  mayRun(thread.session ? thread.turn : project.coordinator.turn) &&
  (thread.turn.state === 'queued' || thread.queue.length > 0 || (thread.continueAt !== undefined && thread.continueAt <= now))

/** Places left under the project's limit. A turn a person starts by typing is never held back. */
const freePlaces = (project: Project) => project.maxRunning - project.threads.filter((thread) => busy(thread.turn)).length
const due = (project: Project, now: number) => project.coordinator.continueAt !== undefined && project.coordinator.continueAt <= now

const reportsReady = (project: Project, now: number) =>
  project.reports.some((report) => !report.woke && !(report.holdUntil && report.holdUntil > now)) &&
  project.autoWakes < AUTO_WAKE_MAX &&
  now - Math.max(...project.reports.map((report) => report.at)) >= REPORT_SETTLE_MS

async function advance(project: Project, now: number): Promise<void> {
  for (const { id } of project.threads.filter((thread) => threadReady(project, thread, now))) {
    let texts: string[] = []
    const claimed = await claim(project.id, (value) => {
      const thread = value.threads.find((item) => item.id === id)
      if (!thread || !threadReady(value, thread, now) || freePlaces(value) < 1) return false
      texts = [...(thread.session ? [] : [thread.task]), ...thread.queue]
      if (!texts.length) texts = [CONTINUE_MESSAGE]
      thread.queue = []
      thread.turn = runningTurn(now)
      delete thread.continueAt
      return true
    })
    if (claimed)
      start(`${project.id}:${id}`, () =>
        runThread(
          claimed,
          claimed.threads.find((item) => item.id === id)!,
          texts,
        ),
      )
  }
  const coordinatorReady = (value: Project) => !busy(value.coordinator.turn) && mayRun(value.coordinator.turn)
  if (coordinatorReady(project) && (project.coordinator.queue.length || due(project, now) || (!project.coordinator.continueAt && reportsReady(project, now)))) {
    let texts: string[] = []
    const claimed = await claim(project.id, (value) => {
      if (!coordinatorReady(value)) return false
      if (value.coordinator.queue.length) {
        texts = value.coordinator.queue
        value.coordinator.queue = []
      } else if (due(value, now)) texts = [CONTINUE_MESSAGE]
      else if (!value.coordinator.continueAt && reportsReady(value, now)) {
        texts = [REPORTS_MESSAGE]
        value.autoWakes += 1
        for (const report of value.reports) report.woke = true
      } else return false
      value.coordinator.turn = runningTurn(now)
      delete value.coordinator.continueAt
      return true
    })
    if (claimed) {
      start(`${project.id}:null`, () => runCoordinator(claimed, texts))
      if (claimed.autoWakes === AUTO_WAKE_MAX && texts[0] === REPORTS_MESSAGE && claimed.coordinator.session)
        void deps
          .notify(
            claimed.coordinator.session,
            `${claimed.name}: the coordinator is waiting for you`,
            `It has run ${AUTO_WAKE_MAX} turns on its own. Later reports wait until you write to it.`,
          )
          .catch(() => {})
    }
  }
}

async function refreshPullRequests(project: Project, now: number): Promise<void> {
  const open = project.threads.filter((thread) => thread.pr?.state === 'OPEN' && threadGroup(thread, now, hostAlive) !== 'resolved')
  if (!open.length || now - (project.prCheckedAt ?? 0) < PR_REFRESH_MS || !mayRun(project.coordinator.turn)) return
  if (
    !(await claim(project.id, (value) => {
      if (now - (value.prCheckedAt ?? 0) < PR_REFRESH_MS) return false
      value.prCheckedAt = now
      return true
    }))
  )
    return
  for (const thread of open) {
    const pr = thread.pr!
    // Unreadable is not closed: the last known state stands.
    const next = await deps.readPullRequest(thread.cwd, pr.number, pr.repo).catch(() => null)
    if (!next || !['OPEN', 'CLOSED', 'MERGED'].includes(next.state)) continue
    if (next.state === pr.state && next.approved === pr.approved && next.autoMerge === pr.autoMerge && Boolean(next.queued) === Boolean(pr.queued)) continue
    await changeThread(project.id, thread.id, (value) => {
      if (value.pr?.url === pr.url) Object.assign(value.pr, next)
      if (next.state === 'MERGED') delete value.reopenedAt
    })
  }
}

let ticking = false
/** One pass over every project. Safe to call from anywhere: it never overlaps itself. */
export async function runProjectsTick(now = Date.now()): Promise<void> {
  if (ticking || !anyProjects()) return
  ticking = true
  try {
    const { projects } = await listProjects()
    const running = projects.length ? await deps.running() : []
    for (const listed of projects) {
      try {
        await followOwnTurns(listed, running, now)
        await followBackground(listed, now)
        const project = await readProject(listed.id)
        if (!project || project.status !== 'active') continue
        await advance(project, now)
        void refreshPullRequests(project, now).catch(() => {})
      } catch (error) {
        console.error('[projects]', message(error))
      }
    }
  } finally {
    ticking = false
  }
}

let timer: ReturnType<typeof setInterval> | null = null
/** Started by a view or a project turn, never at boot: with no projects open there is nothing to follow. */
export function ensureProjectHost(): void {
  if (timer || process.env.BRUMBY_PROJECTS_HOST === '0') return
  timer = setInterval(() => {
    void runProjectsTick().catch(() => {})
  }, TICK_MS)
  timer.unref?.()
}
export function stopProjectHost(): void {
  if (timer) clearInterval(timer)
  timer = null
}
