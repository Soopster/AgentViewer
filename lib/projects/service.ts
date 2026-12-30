// Every change to a project. An operation only edits the record: a thread to start or a message to
// send is left queued there, and the process that owns the session picks it up (host.ts). That is
// what lets the CLI, a second window and an agent's tool all ask for the same thing safely.
import { randomBytes } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import {
  INSTRUCTIONS_MAX_CHARS,
  RUNNING_DEFAULT,
  RUNNING_MAX,
  threadGroup,
  threadInterrupted,
  type Project,
  type ProjectConversation,
  type RecentSession,
  type ProjectAgentChoice,
  type ProjectDetail,
  type ProjectOperation,
  type ProjectResult,
  type ProjectSchedule,
  type ProjectSourceSession,
  type ProjectThread,
  type ProjectTurn,
  type ProjectUsageRow,
  type ProjectView,
  type ProjectsSnapshot,
} from './model'
import { EXPLORE_MESSAGE, pickUpMessage } from './context'
import { conversationText, readConversation } from './conversation'
import { attachPath, deliverFile, detachFile, filesDirectory, forget, listFiles, listNotes, memoryDirectory, remember, saveNote } from './memory'
import { deleteProjectDirectory, insertProject, listProjects, projectDirectory, projectForSession, readProject, updateProject } from './store'

const OPEN_THREADS_MAX = 50
const SUGGESTIONS_MAX = 10,
  SETUP_MAX = 12
const newId = () => randomBytes(3).toString('hex')
const idle = (): ProjectTurn => ({ state: 'done', hostPid: 0, at: 0 })

export function hostAlive(pid: number): boolean {
  if (!pid) return false
  if (pid === process.pid) return true
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function text(value: unknown, what: string, max: number): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${what} is required`)
  if (value.length > max) throw new Error(`${what} can be ${max.toLocaleString('en')} characters`)
  return value.trim()
}
const optional = (value: unknown, what: string, max: number) => (value === undefined || value === null || value === '' ? '' : text(value, what, max))

function directory(value: string): string {
  if (!path.isAbsolute(value) || !existsSync(value) || !statSync(value).isDirectory()) throw new Error(`Not a folder: ${value}`)
  return path.resolve(value)
}

function agentChoice(value: ProjectAgentChoice | undefined): ProjectAgentChoice {
  if (!value?.provider) return { provider: 'claude' }
  return {
    provider: value.provider,
    ...(value.providerInstanceId ? { providerInstanceId: value.providerInstanceId } : {}),
    ...(value.model ? { model: value.model } : {}),
    ...(value.effort ? { effort: value.effort } : {}),
  }
}

export function findThread(project: Project, id: string): ProjectThread {
  const thread = project.threads.find((item) => item.id === id) ?? project.threads.find((item) => item.title.toLowerCase() === id.trim().toLowerCase())
  if (!thread) throw new Error(`No thread "${id}" in ${project.name}`)
  return thread
}

export function projectView(project: Project, now = Date.now()): ProjectView {
  const groups = Object.fromEntries(project.threads.map((thread) => [thread.id, threadGroup(thread, now, hostAlive)]))
  return {
    ...project,
    groups,
    interrupted: project.threads.filter((thread) => threadInterrupted(thread, hostAlive)).map((thread) => thread.id),
    waiting: Object.values(groups).filter((group) => group === 'waiting').length,
  }
}

export async function readProjects(): Promise<ProjectsSnapshot> {
  const { projects, problems } = await listProjects()
  return { projects: projects.map((project) => projectView(project)), problems }
}

/** A project by id, or by name when only one has it. */
export async function resolveProject(reference: string): Promise<Project> {
  const { projects } = await listProjects()
  const wanted = reference.trim().toLowerCase()
  const byId = projects.find((project) => project.id === wanted)
  if (byId) return byId
  const named = projects.filter((project) => project.name.toLowerCase() === wanted)
  if (named.length !== 1) throw new Error(named.length ? `More than one project is called "${reference}"; use its id` : `No project "${reference}"`)
  return named[0]!
}

/** Tokens and cost per session. A session the archive has not read, or a model with no price, is unknown and not zero. */
async function usageRows(project: Project): Promise<ProjectUsageRow[]> {
  const { readArchive } = await import('../archive/store')
  const { records } = await readArchive()
  const all = Object.values(records)
  const row = (label: string, provider: string, sessionId: string | undefined): ProjectUsageRow => {
    const record = sessionId ? all.find((item) => item.sessionId === sessionId && item.provider === provider) : undefined
    if (!record?.usage.length) return { label, provider, tokens: null, cost: null }
    return {
      label,
      provider,
      tokens: record.usage.reduce((sum, item) => sum + item.input + item.output + item.cacheRead + item.cacheWrite, 0),
      cost: record.usage.some((item) => item.cost === null) ? null : record.usage.reduce((sum, item) => sum + item.cost!, 0),
    }
  }
  return [
    row('Coordinator', project.coordinator.provider, project.coordinator.session?.sessionId),
    ...project.threads.map((thread) => row(thread.title, thread.agent.provider, thread.session?.sessionId)),
    ...[{ title: 'Coordinator', replaced: project.coordinator.replaced }, ...project.threads].flatMap(({ title, replaced }) =>
      (replaced ?? []).map((session) => row(`${title}, before a restart`, session.provider, session.sessionId)),
    ),
  ]
}

async function scheduleRows(project: Project): Promise<ProjectSchedule[]> {
  if (!project.scheduleIds.length) return []
  const [{ listSchedulesWithRuns }, { describeTrigger }] = await Promise.all([import('../schedules/service'), import('../schedules/cron')])
  return listSchedulesWithRuns()
    .filter((item) => project.scheduleIds.includes(item.id))
    .map((item) => ({
      id: item.id,
      name: item.name,
      when: describeTrigger(item.trigger),
      prompt: item.prompt,
      enabled: item.enabled,
      ...(item.nextRunAt ? { nextRunAt: item.nextRunAt } : {}),
      ...(item.recentRuns[0]?.outcome === 'failed' ? { lastError: item.recentRuns[0].error ?? 'failed' } : {}),
    }))
}

export async function readProjectDetail(id: string): Promise<ProjectDetail> {
  const project = await readProject(id)
  if (!project) throw new Error(`No project "${id}"`)
  const [notes, files, schedules, usage] = await Promise.all([listNotes(id), listFiles(id), scheduleRows(project), usageRows(project)])
  const from = new Map(
    project.outputs.map((item) => [
      item.name,
      item.from ? (project.threads.find((thread) => thread.id === item.from)?.title ?? 'a removed thread') : 'the coordinator',
    ]),
  )
  return {
    notes,
    filesPath: filesDirectory(id),
    files: files.map((file) => ({ ...file, ...(from.has(file.name) ? { from: from.get(file.name)! } : {}) })),
    schedules,
    usage,
  }
}

function addThread(
  project: Project,
  input: { title: string; task: string; repository?: string; worktree?: boolean; base?: string; agent?: Partial<ProjectAgentChoice> },
  now: number,
): ProjectThread {
  if (project.status !== 'active') throw new Error(`${project.name} is ${project.status}; resume it first`)
  const open = project.threads.filter((thread) => threadGroup(thread, now, hostAlive) !== 'resolved').length
  if (open >= OPEN_THREADS_MAX) throw new Error(`${project.name} already has ${OPEN_THREADS_MAX} open threads; resolve some first`)
  const title = text(input.title, 'A thread title', 120),
    task = text(input.task, 'A task', 20_000)
  let repository: string | undefined = project.repositories[0]
  if (input.repository) {
    repository = project.repositories.find((item) => item === input.repository || path.basename(item) === input.repository)
    if (!repository) throw new Error(`"${input.repository}" is not one of this project's repositories`)
  }
  // Another provider's model and account mean nothing here, so they are not inherited across providers.
  const defaults =
    !input.agent?.provider || input.agent.provider === project.threadDefaults.provider
      ? project.threadDefaults
      : { provider: input.agent.provider, permissionMode: project.threadDefaults.permissionMode }
  const chosen = Object.fromEntries(Object.entries(input.agent ?? {}).filter(([, value]) => value))
  const cwd = repository ?? projectDirectory(project.id)
  const thread: ProjectThread = {
    id: newId(),
    title,
    task,
    session: null,
    cwd,
    agent: { ...defaults, ...chosen },
    queue: [],
    turn: { state: 'queued', hostPid: 0, at: now },
    createdAt: now,
    activeAt: now,
  }
  // The worktree is made when the thread starts; its path is not known until then.
  const base = optional(input.base, 'A branch', 200)
  if (base && !/^[\w][\w./@-]*$/.test(base)) throw new Error(`Not a branch name: ${base}`)
  if (repository && input.worktree !== false) thread.worktree = { path: '', branch: '', repoRoot: repository, ...(base ? { base } : {}) }
  project.threads.push(thread)
  return thread
}

function parseWhen(when: string) {
  // Reuses /schedule's grammar, which wants a prompt after the time and quotes round a cron expression.
  const spec = /^[\d*/,-]+(\s+[\w*/,-]+){4}$/.test(when.trim()) ? `"${when.trim()}"` : when.trim()
  return import('../schedules/slash').then(({ parseScheduleSlash }) => {
    const parsed = parseScheduleSlash(`${spec} run`)
    if ('error' in parsed) throw new Error(`Could not read when "${when}". Try "every weekday at 9am", "every 2h" or "0 9 * * 1-5".`)
    return parsed.trigger
  })
}

async function setSchedules(ids: readonly string[], enabled: boolean): Promise<string[]> {
  if (!ids.length) return []
  const { listSchedulesWithRuns, setScheduleEnabled } = await import('../schedules/service')
  const changed = listSchedulesWithRuns()
    .filter((item) => ids.includes(item.id) && item.enabled !== enabled)
    .map((item) => item.id)
  for (const id of changed) setScheduleEnabled(id, enabled)
  return changed
}

const reopen = (thread: ProjectThread, now: number) => {
  thread.activeAt = now
  if (thread.resolvedAt) {
    delete thread.resolvedAt
    thread.reopenedAt = now
  }
}

/** A chat that becomes a thread keeps its own folder and history. */
async function sessionThread(from: ProjectSourceSession, now: number): Promise<ProjectThread> {
  const taken = await projectForSession(from.sessionId)
  if (taken) throw new Error(`That session already belongs to ${taken.project.name}`)
  const who = { provider: from.provider, ...(from.providerInstanceId ? { providerInstanceId: from.providerInstanceId } : {}) }
  return {
    id: newId(),
    title: (from.title?.trim() || 'Moved session').slice(0, 120),
    task: 'Continue the work this session already holds.',
    session: { ...who, sessionId: from.sessionId },
    cwd: directory(from.cwd),
    agent: who,
    titled: true,
    queue: [],
    turn: { ...idle(), at: now },
    createdAt: now,
    activeAt: now,
  }
}

/** Follow its pull request, or stop. A project that is not running wakes nobody. */
export async function watchPullRequest(thread: ProjectThread, on: boolean): Promise<void> {
  if (!thread.session || !thread.pr) return
  const { findPrWatch, startPrWatch, stopPrWatch } = await import('../github/watchStore')
  const { provider, sessionId, providerInstanceId } = thread.session
  const target = { provider, sessionId, ...(providerInstanceId ? { providerInstanceId } : {}) } as Parameters<typeof stopPrWatch>[0]
  if (!on) stopPrWatch(target)
  else if (thread.pr.state === 'OPEN' && !thread.unwatched && !findPrWatch(target))
    startPrWatch(target, { url: thread.pr.url, number: thread.pr.number, repo: thread.pr.repo, cwd: thread.cwd, state: 'OPEN' }, thread.cwd)
}

/** Schedules name the conversation they write to, so they follow it to a new one. */
export async function retargetSchedules(project: Project): Promise<void> {
  const { session } = project.coordinator
  if (!session || !project.scheduleIds.length) return
  const { updateSchedule } = await import('../schedules/service')
  for (const id of project.scheduleIds) {
    try {
      updateSchedule(id, {
        action: {
          kind: 'prompt-session',
          sessionId: session.sessionId,
          provider: session.provider,
          ...(session.providerInstanceId ? { instance: session.providerInstanceId } : {}),
        },
      })
    } catch {
      /* already gone */
    }
  }
}

/** Ask whoever runs these turns to stop them. */
function requestStop(project: Project): void {
  if (project.coordinator.turn.state === 'running' && hostAlive(project.coordinator.turn.hostPid)) project.coordinator.stopRequested = true
  for (const thread of project.threads) if (thread.turn.state === 'running' && hostAlive(thread.turn.hostPid)) thread.stopRequested = true
}

/** The next message opens a new conversation, which is told the end of this one. */
function startOver(owner: Project['coordinator'] | ProjectThread): void {
  if (owner.session) {
    owner.previous = owner.session
    owner.replaced = [...(owner.replaced ?? []), owner.session]
  }
  owner.session = null
  delete owner.restart
  delete owner.titled
  delete owner.lastReply
  delete owner.continueAt
  owner.turn = idle()
}
export const restartCoordinator = (project: Project): void => startOver(project.coordinator)
/** A thread has work in hand, so its new session begins at once, in the same worktree. */
export function restartThread(thread: ProjectThread, now = Date.now()): void {
  startOver(thread)
  thread.turn = { state: 'queued', hostPid: 0, at: now }
  thread.activeAt = now
}

const anyRunning = (project: Project) =>
  [project.coordinator.turn, ...project.threads.map((thread) => thread.turn)].some((turn) => turn.state === 'running' && hostAlive(turn.hostPid))

/** Lets a removed thread go: nothing watches for it, and its worktree goes only if that loses nothing. Returns what was kept. */
async function leaveThread(thread: ProjectThread): Promise<string | null> {
  await watchPullRequest(thread, false)
  const { listWorktreeTasks, removeWorktreeTask } = await import('../worktreeTasks')
  const kept: string[] = []
  for (const worktree of [thread.worktree, ...(thread.added ?? [])]) {
    if (!worktree?.path) continue
    const task = (await listWorktreeTasks(worktree.repoRoot)).find((item) => item.branch === worktree.branch)
    if (!task) continue
    // An open pull request's branch is kept even when it is level with this checkout.
    const wanted = task.dirtyFiles !== 0 || task.aheadCommits !== 0 || thread.pr?.state === 'OPEN'
    if (
      wanted ||
      !(await removeWorktreeTask(task).then(
        () => true,
        () => false,
      ))
    )
      kept.push(`${task.branch} (${task.path})`)
  }
  return kept.join(', ') || null
}

/** Removes what is certainly unwanted and names the rest: a worktree with work in it is never deleted. */
async function deleteProject(project: Project): Promise<string> {
  if (anyRunning(project)) throw new Error('Something is still running in this project. Pause it, then delete it once its turns have stopped.')
  const { deleteSchedule } = await import('../schedules/service')
  for (const id of project.scheduleIds) {
    try {
      deleteSchedule(id)
    } catch {
      /* already gone */
    }
  }
  const kept: string[] = []
  for (const thread of project.threads) {
    const left = await leaveThread(thread)
    if (left) kept.push(left)
  }
  await deleteProjectDirectory(project.id)
  return `Deleted ${project.name}. Its sessions and pull requests are untouched.${kept.length ? ` Kept worktrees with work in them: ${kept.join(', ')}.` : ''}`
}

/** The newest sessions of this project's repositories that belong to no project. */
export async function readRecentSessions(projectId: string): Promise<RecentSession[]> {
  const project = await resolveProject(projectId)
  const { listViewSessions } = await import('../sessionReads')
  const taken = new Set(
    (await listProjects()).projects
      .flatMap((item) => [item.coordinator.session, ...item.threads.map((thread) => thread.session)])
      .map((session) => session?.sessionId),
  )
  const places = project.repositories.length ? project.repositories : [undefined]
  const sessions = (
    await Promise.all(
      places.map((dir) => listViewSessions({ provider: 'all', limit: 40, offset: 0, ...(dir ? { dir, includeWorktrees: true } : {}) }).catch(() => [])),
    )
  ).flat()
  return sessions
    .filter((session) => session.cwd && !taken.has(session.sessionId) && !/COORD-/.test(session.cwd))
    .sort((a, b) => (b.lastModified ?? 0) - (a.lastModified ?? 0))
    .slice(0, 12)
    .map((session) => ({
      provider: session.provider ?? 'claude',
      sessionId: session.sessionId,
      ...(session.providerInstanceId ? { providerInstanceId: session.providerInstanceId } : {}),
      title: (session.customTitle || session.summary || session.firstPrompt || session.sessionId).replace(/\s+/g, ' ').slice(0, 120),
      cwd: session.cwd!,
      at: session.lastModified ?? 0,
    }))
}

export async function readProjectConversation(projectId: string, threadId: string | null): Promise<ProjectConversation> {
  const project = await resolveProject(projectId)
  const owner = threadId ? findThread(project, threadId) : project.coordinator
  const running = owner.turn.state === 'running' && hostAlive(owner.turn.hostPid)
  return owner.session ? readConversation(owner.session, running) : { entries: [], tasks: [], cut: false, doing: null }
}

const pickUpText = async (from: ProjectSourceSession, fresh: boolean) =>
  pickUpMessage({ ...from, title: from.title?.trim() || from.sessionId, cwd: directory(from.cwd) }, await conversationText(from).catch(() => ''), fresh)

export async function applyProject(operation: ProjectOperation, now = Date.now()): Promise<ProjectResult> {
  if (operation.type === 'create') {
    const name = text(operation.name, 'A name', 80)
    const id = `${
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'project'
    }-${newId()}`
    const repositories = [...new Set((operation.repositories ?? []).map(directory))]
    const coordinator = agentChoice(operation.coordinator)
    const project: Project = {
      id,
      name,
      goal: optional(operation.goal, 'The goal', 2_000),
      instructions: optional(operation.instructions, 'Instructions', INSTRUCTIONS_MAX_CHARS),
      repositories,
      coordinator: { ...coordinator, session: null, cwd: repositories[0] ?? projectDirectory(id), turn: idle(), queue: [] },
      // Auto lets a thread work while nobody watches: a classifier judges each call and asks only when unsure.
      threadDefaults: { ...agentChoice(operation.threadDefaults ?? coordinator), permissionMode: operation.threadDefaults?.permissionMode ?? 'auto' },
      continueOnLimitReset: true,
      maxRunning: RUNNING_DEFAULT,
      alerts: 'attention',
      pullRequests: 'asked',
      status: 'active',
      threads: [],
      reports: [],
      autoWakes: 0,
      suggestions: [],
      setup: [],
      outputs: [],
      scheduleIds: [],
      pausedScheduleIds: [],
      folders: [],
      createdAt: now,
      updatedAt: now,
    }
    if (operation.fromSession) project.threads.push(await sessionThread(operation.fromSession, now))
    if (operation.pickUp) project.coordinator.queue.push(await pickUpText(operation.pickUp, true))
    else if (operation.explore) project.coordinator.queue.push(EXPLORE_MESSAGE)
    await insertProject(project)
    const missed: string[] = []
    for (const path of operation.attach ?? [])
      await applyProject({ type: 'attach', project: id, path }, now).catch((error) => missed.push(error instanceof Error ? error.message : String(error)))
    return {
      message: `Created ${name}${missed.length ? `. Not attached: ${missed.join('; ')}` : ''}`,
      project: id,
      ...(missed.length ? { incomplete: true } : {}),
    }
  }

  const project = await resolveProject(operation.project)
  const id = project.id
  const done = (message: string, thread?: string): ProjectResult => ({ message, project: id, ...(thread ? { thread } : {}) })
  const change = (mutate: (value: Project) => void) => updateProject(id, mutate, now)
  const active = (value: Project) => {
    if (value.status !== 'active') throw new Error(`${value.name} is ${value.status}; resume it first`)
  }

  switch (operation.type) {
    case 'update': {
      const { coordinator, ...patch } = operation.patch
      await change((value) => {
        if (patch.name !== undefined) value.name = text(patch.name, 'A name', 80)
        if (patch.icon !== undefined) value.icon = optional(patch.icon, 'The icon', 8) || undefined
        if (patch.goal !== undefined) value.goal = optional(patch.goal, 'The goal', 2_000)
        if (patch.instructions !== undefined) value.instructions = optional(patch.instructions, 'Instructions', INSTRUCTIONS_MAX_CHARS)
        if (patch.repositories !== undefined) value.repositories = [...new Set(patch.repositories.map(directory))]
        if (patch.threadDefaults !== undefined)
          value.threadDefaults = {
            ...agentChoice(patch.threadDefaults),
            ...(patch.threadDefaults.permissionMode ? { permissionMode: patch.threadDefaults.permissionMode } : {}),
          }
        if (patch.setupCommand !== undefined) value.setupCommand = optional(patch.setupCommand, 'The setup command', 4_000) || undefined
        if (patch.maxRunning !== undefined) {
          if (!Number.isInteger(patch.maxRunning) || patch.maxRunning < 1 || patch.maxRunning > RUNNING_MAX)
            throw new Error(`Threads at once is a number from 1 to ${RUNNING_MAX}`)
          value.maxRunning = patch.maxRunning
        }
        if (patch.alerts !== undefined) {
          if (!['attention', 'turns', 'off'].includes(patch.alerts)) throw new Error('Alerts are attention, turns or off')
          value.alerts = patch.alerts
        }
        if (patch.pullRequests !== undefined) {
          if (!['asked', 'ready'].includes(patch.pullRequests)) throw new Error('Pull requests are opened when asked or when ready')
          value.pullRequests = patch.pullRequests
        }
        if (patch.continueOnLimitReset !== undefined) value.continueOnLimitReset = patch.continueOnLimitReset === true
        if (coordinator) {
          if (value.coordinator.session && coordinator.provider !== value.coordinator.provider)
            throw new Error('The coordinator conversation has started; its provider cannot change')
          const { provider: _provider, providerInstanceId: _instance, model: _model, effort: _effort, ...rest } = value.coordinator
          value.coordinator = { ...rest, ...agentChoice(coordinator) }
        }
        if (!value.coordinator.session) value.coordinator.cwd = value.repositories[0] ?? projectDirectory(id)
      })
      return done('Saved')
    }
    case 'pause':
    case 'archive': {
      const stopped = await setSchedules(project.scheduleIds, false)
      await change((value) => {
        value.status = operation.type === 'pause' ? 'paused' : 'archived'
        value.pausedScheduleIds = [...new Set([...value.pausedScheduleIds, ...stopped])]
        requestStop(value)
      })
      for (const thread of project.threads) await watchPullRequest(thread, false)
      return done(operation.type === 'pause' ? `Paused ${project.name}: turns are being stopped and schedules are off` : `Archived ${project.name}`)
    }
    case 'resume': {
      await change((value) => {
        value.status = 'active'
        value.pausedScheduleIds = []
      })
      await setSchedules(
        project.pausedScheduleIds.filter((item) => project.scheduleIds.includes(item)),
        true,
      )
      for (const thread of project.threads) if (threadGroup(thread, now, hostAlive) !== 'resolved') await watchPullRequest(thread, true)
      return done(`Resumed ${project.name}`)
    }
    case 'delete':
      return { message: await deleteProject(project) }
    case 'message': {
      const message = text(operation.text, 'A message', 40_000)
      await change((value) => {
        active(value)
        value.coordinator.queue.push(message)
      })
      return done('Sent to the coordinator')
    }
    case 'explore': {
      await change((value) => {
        active(value)
        if (!value.coordinator.queue.includes(EXPLORE_MESSAGE)) value.coordinator.queue.push(EXPLORE_MESSAGE)
      })
      return done('The coordinator is looking the project over; it will propose a setup')
    }
    case 'stop-coordinator': {
      let live = false
      await change((value) => {
        const owner = value.coordinator
        live = owner.turn.state === 'running' && hostAlive(owner.turn.hostPid)
        owner.queue = []
        delete owner.continueAt
        if (live) owner.stopRequested = true
      })
      return done(live ? 'Stopping the coordinator' : 'The coordinator is not running')
    }
    case 'restart-coordinator': {
      await change((value) => {
        const owner = value.coordinator
        if (!owner.session) throw new Error('The coordinator has not started yet')
        delete owner.continueAt
        if (owner.turn.state === 'running' && hostAlive(owner.turn.hostPid)) {
          owner.stopRequested = true
          owner.restart = true
        } else restartCoordinator(value)
      })
      return done('The coordinator starts a new conversation with your next message. Threads, memory and schedules carry over.')
    }
    case 'restart-thread': {
      let thread: ProjectThread
      await change((value) => {
        active(value)
        thread = findThread(value, operation.thread)
        if (!thread.session) throw new Error('That thread has not started yet')
        delete thread.resolvedAt
        thread.reopenedAt = now
        if (thread.turn.state === 'running' && hostAlive(thread.turn.hostPid)) {
          thread.stopRequested = true
          thread.restart = true
        } else restartThread(thread, now)
      })
      await watchPullRequest(
        project.threads.find((item) => item.id === thread!.id)!,
        false,
      )
      return done(`[${thread!.id}] ${thread!.title} goes on in a new session, in the same folder`, thread!.id)
    }
    case 'add-session': {
      const thread = await sessionThread(operation.session, now)
      await change((value) => {
        active(value)
        value.threads.push(thread)
      })
      return done(`Moved "${thread.title}" into ${project.name} as thread [${thread.id}]`, thread.id)
    }
    case 'pick-up': {
      const message = await pickUpText(operation.session, false)
      await change((value) => {
        active(value)
        value.coordinator.queue.push(message)
      })
      return done(`The coordinator is picking up "${operation.session.title ?? 'that session'}"`)
    }
    case 'answer': {
      const { ask, token, response, answers } = operation.answer
      if (!response && !answers) throw new Error('Choose allow or reject')
      let title = ''
      await change((value) => {
        const owner = operation.thread ? findThread(value, operation.thread) : value.coordinator
        const asked = owner.turn.asks?.find((item) => item.id === ask && item.token === token)
        if (!asked || !hostAlive(owner.turn.hostPid)) throw new Error('That was already answered, or its turn has ended')
        if (asked.inChat) throw new Error('Open the session to answer this one')
        title = asked.title
        owner.answers = [
          ...(owner.answers ?? []).filter((item) => item.ask !== ask),
          { ask, token, ...(response ? { response } : {}), ...(answers ? { answers } : {}) },
        ]
        owner.turn.asks = owner.turn.asks!.filter((item) => item !== asked)
        if (!owner.turn.asks.length) {
          delete owner.turn.asks
          delete owner.turn.needsInput
        }
        delete owner.turn.answerError
      })
      return done(response === 'reject' ? `Declined: ${title}` : `Answered: ${title}`)
    }
    case 'start-thread': {
      let thread: ProjectThread
      await change((value) => {
        thread = addThread(value, operation, now)
      })
      return done(`Starting thread [${thread!.id}] ${thread!.title} on ${thread!.agent.provider}`, thread!.id)
    }
    case 'message-thread': {
      const message = text(operation.text, 'A message', 40_000)
      let thread: ProjectThread
      await change((value) => {
        active(value)
        thread = findThread(value, operation.thread)
        const resolved = threadGroup(thread, now, hostAlive) === 'resolved'
        thread.queue.push(message)
        thread.activeAt = now
        delete thread.continueAt
        if (resolved) {
          delete thread.resolvedAt
          thread.reopenedAt = now
        }
      })
      return done(
        `Sent to [${thread!.id}] ${thread!.title}${thread!.turn.state === 'running' ? '; it is delivered when the current turn ends' : ''}`,
        thread!.id,
      )
    }
    case 'stop-thread': {
      let thread: ProjectThread,
        live = false
      await change((value) => {
        thread = findThread(value, operation.thread)
        live = thread.turn.state === 'running' && hostAlive(thread.turn.hostPid)
        thread.queue = []
        delete thread.continueAt
        if (live) thread.stopRequested = true
        else thread.turn = { state: 'done', hostPid: 0, at: now }
      })
      return done(live ? `Stopping [${thread!.id}] ${thread!.title}` : `[${thread!.id}] ${thread!.title} is not running`, thread!.id)
    }
    case 'resolve-thread': {
      let thread: ProjectThread
      await change((value) => {
        thread = findThread(value, operation.thread)
        if (thread.turn.state === 'running' && hostAlive(thread.turn.hostPid)) throw new Error(`[${thread.id}] ${thread.title} is still working; stop it first`)
        Object.assign(thread, { resolvedAt: now, queue: [], turn: { state: 'done', hostPid: 0, at: now } })
        delete thread.reopenedAt
        delete thread.continueAt
      })
      return done(`Resolved [${thread!.id}] ${thread!.title}`, thread!.id)
    }
    case 'reopen-thread': {
      let thread: ProjectThread
      await change((value) => {
        thread = findThread(value, operation.thread)
        delete thread.resolvedAt
        thread.reopenedAt = now
      })
      return done(`Reopened [${thread!.id}] ${thread!.title}`, thread!.id)
    }
    case 'delete-thread': {
      let thread: ProjectThread
      await change((value) => {
        thread = findThread(value, operation.thread)
        if (thread.turn.state === 'running' && hostAlive(thread.turn.hostPid)) throw new Error(`[${thread.id}] ${thread.title} is still working; stop it first`)
        value.threads = value.threads.filter((item) => item !== thread)
        value.reports = value.reports.filter((item) => item.threadId !== thread.id)
      })
      const kept = await leaveThread(thread!)
      return done(`Deleted the thread ${thread!.title}. Its session is still in your list.${kept ? ` Kept its worktree, which has work in it: ${kept}.` : ''}`)
    }
    case 'update-thread': {
      const { patch } = operation
      let thread: ProjectThread
      await change((value) => {
        thread = findThread(value, operation.thread)
        if (patch.title !== undefined) {
          thread.title = text(patch.title, 'A thread title', 120)
          delete thread.titled
        }
        for (const key of ['model', 'effort', 'permissionMode'] as const)
          if (patch[key] !== undefined) {
            const next = optional(patch[key], key, 120)
            if (next) thread.agent[key] = next
            else delete thread.agent[key]
          }
        if (patch.watch !== undefined) {
          if (patch.watch) delete thread.unwatched
          else thread.unwatched = true
        }
      })
      if (patch.watch !== undefined) await watchPullRequest(thread!, patch.watch && project.status === 'active')
      return done(
        patch.watch === undefined
          ? `Changed [${thread!.id}] ${thread!.title}; it applies from the next turn`
          : patch.watch
            ? 'It follows its pull request again'
            : 'It no longer follows its pull request',
        thread!.id,
      )
    }
    case 'add-repository': {
      active(project)
      const thread = findThread(project, operation.thread)
      const wanted =
        project.repositories.find((item) => item === operation.repository || path.basename(item) === operation.repository) ?? directory(operation.repository)
      if (wanted === (thread.worktree?.repoRoot ?? thread.cwd)) throw new Error('This thread already works in that repository')
      const known = thread.added?.find((item) => item.repoRoot === wanted)
      const made = known ?? (await (await import('./worktrees')).createThreadWorktree(wanted, thread.title))
      if (!made) throw new Error(`${wanted} is not a git repository with a commit to branch from`)
      if (!known)
        await change((value) => {
          const item = findThread(value, thread.id)
          item.added = [...(item.added ?? []), { ...made, repoRoot: wanted }]
        })
      return done(
        `${known ? 'You already have' : 'Added'} ${wanted} to this thread only: work in ${made.path}, on branch ${made.branch}. Read its CLAUDE.md or AGENTS.md before you change anything; its dependencies are not installed.`,
        thread.id,
      )
    }
    case 'recommend': {
      const { item } = operation
      if (item.kind === 'repository') directory(item.path)
      else if (item.kind === 'schedule') {
        text(item.name, 'A name', 120)
        text(item.prompt, 'A prompt', 8_000)
        await parseWhen(text(item.when, 'When', 200))
      } else if (item.kind === 'instructions') text(item.text, 'Instructions', INSTRUCTIONS_MAX_CHARS)
      else throw new Error('Recommend a repository, a schedule or instructions')
      const same = (other: Project['setup'][number]) =>
        other.kind === item.kind &&
        (item.kind === 'repository'
          ? (other as { path: string }).path === item.path
          : item.kind === 'schedule'
            ? (other as { name: string }).name === item.name
            : true)
      await change((value) => {
        if (item.kind === 'repository' && value.repositories.includes(item.path)) throw new Error('The project already has that repository')
        value.setup = [...value.setup.filter((other) => !same(other)), { ...item, id: newId() } as Project['setup'][number]].slice(-SETUP_MAX)
      })
      return done('Recommended; the user can apply it from the project')
    }
    case 'apply-setup': {
      const chosen = project.setup.filter((item) => operation.items.includes(item.id))
      if (chosen.some((item) => item.kind === 'schedule') && !project.coordinator.session)
        throw new Error('Send the coordinator a message first; schedules go to that conversation')
      for (const item of chosen)
        if (item.kind === 'schedule')
          await applyProject({ type: 'schedule', project: id, name: item.name, when: item.when, prompt: item.prompt, enabled: true }, now)
      await change((value) => {
        for (const item of chosen) {
          if (item.kind === 'repository') value.repositories = [...new Set([...value.repositories, directory(item.path)])]
          else if (item.kind === 'instructions')
            value.instructions = text(value.instructions ? `${value.instructions}\n\n${item.text}` : item.text, 'Instructions', INSTRUCTIONS_MAX_CHARS)
        }
        value.setup = value.setup.filter((item) => !project.setup.some((seen) => seen.id === item.id))
      })
      return done(chosen.length ? `Updated the setup: ${chosen.length} added` : 'Dismissed the recommendations')
    }
    case 'deliver': {
      const found = await projectForSession(operation.session)
      if (found?.project.id !== id) throw new Error('Only a session of this project can deliver a file to it')
      const from = found.thread?.id ?? null
      const name = await deliverFile(id, operation.path, found.thread?.cwd ?? found.project.coordinator.cwd, (value) =>
        found.project.outputs.some((item) => item.name === value && item.from === from),
      )
      await change((value) => {
        value.outputs = [...value.outputs.filter((item) => item.name !== name), { name, from, at: now }]
      })
      return done(`Delivered ${name} to the project's files`)
    }
    case 'start-all-suggestions': {
      let count = 0
      await change((value) => {
        for (const item of value.suggestions) {
          addThread(value, item, now)
          count += 1
        }
        value.suggestions = []
      })
      return done(`Starting ${count} thread${count === 1 ? '' : 's'}`)
    }
    case 'suggest': {
      const title = text(operation.title, 'A title', 120),
        task = text(operation.task, 'A task', 20_000)
      await change((value) => {
        value.suggestions = [...value.suggestions.filter((item) => item.title !== title), { id: newId(), title, task }].slice(-SUGGESTIONS_MAX)
      })
      return done(`Suggested "${title}"; the user can start it from the project`)
    }
    case 'start-suggestion':
    case 'dismiss-suggestion': {
      let thread: ProjectThread | undefined
      await change((value) => {
        const suggestion = value.suggestions.find((item) => item.id === operation.suggestion)
        if (!suggestion) throw new Error('That suggestion is gone')
        if (operation.type === 'start-suggestion') thread = addThread(value, suggestion, now)
        value.suggestions = value.suggestions.filter((item) => item !== suggestion)
      })
      return done(thread ? `Starting thread [${thread.id}] ${thread.title}` : 'Dismissed', thread?.id)
    }
    case 'remember':
      return done(`Remembered as ${await remember(id, text(operation.title, 'A title', 120), text(operation.text, 'Text', 20_000))}`)
    case 'save-note':
      await saveNote(id, operation.name, String(operation.content), operation.sha256)
      return done(`Saved ${operation.name}`)
    case 'forget':
      await forget(id, operation.name.endsWith('.md') ? operation.name : `${operation.name}.md`)
      return done(`Forgot ${operation.name}`)
    case 'attach': {
      const { folder, file } = await attachPath(id, operation.path, operation.replace)
      if (folder)
        await change((value) => {
          value.folders = [...new Set([...value.folders, folder])]
        })
      return done(folder ? `Attached the folder ${folder}` : `Copied ${file} into the project`)
    }
    case 'detach': {
      if (project.folders.includes(operation.path))
        await change((value) => {
          value.folders = value.folders.filter((item) => item !== operation.path)
        })
      else {
        await detachFile(id, operation.path)
        await change((value) => {
          value.outputs = value.outputs.filter((item) => item.name !== operation.path)
        })
      }
      return done(`Removed ${operation.path}`)
    }
    case 'schedule': {
      active(project)
      const { session } = project.coordinator
      if (!session) throw new Error('Send the coordinator a message first; schedules go to that conversation')
      const [trigger, { createSchedule }] = await Promise.all([parseWhen(text(operation.when, 'When', 200)), import('../schedules/service')])
      const schedule = createSchedule(
        {
          name: text(operation.name, 'A name', 120),
          trigger,
          prompt: text(operation.prompt, 'A prompt', 8_000),
          overlap: 'queue',
          enabled: operation.enabled === true,
          action: {
            kind: 'prompt-session',
            sessionId: session.sessionId,
            provider: session.provider,
            ...(session.providerInstanceId ? { instance: session.providerInstanceId } : {}),
          },
        },
        now,
      )
      await change((value) => {
        value.scheduleIds.push(schedule.id)
      })
      return done(schedule.enabled ? `Scheduled "${schedule.name}"` : `Added "${schedule.name}", off until the user turns it on`)
    }
    case 'toggle-schedule':
    case 'delete-schedule': {
      if (!project.scheduleIds.includes(operation.schedule)) throw new Error('That schedule is not part of this project')
      const schedules = await import('../schedules/service')
      if (operation.type === 'delete-schedule') {
        schedules.deleteSchedule(operation.schedule)
        await change((value) => {
          value.scheduleIds = value.scheduleIds.filter((item) => item !== operation.schedule)
          value.pausedScheduleIds = value.pausedScheduleIds.filter((item) => item !== operation.schedule)
        })
        return done('Deleted the schedule')
      }
      active(project)
      const current = schedules.listSchedulesWithRuns().find((item) => item.id === operation.schedule)
      if (!current) throw new Error('That schedule is gone')
      schedules.setScheduleEnabled(current.id, !current.enabled)
      return done(`Turned ${current.enabled ? 'off' : 'on'} "${current.name}"`)
    }
    default:
      throw new Error(`Unknown project operation: ${String((operation as { type?: unknown }).type)}`)
  }
}

export { memoryDirectory }
