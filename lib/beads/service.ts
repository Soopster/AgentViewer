// The server side of Beads: reading a repository's board and everything that reaches
// outside it (GitHub gates, new chats, Coordinator teams). The send path and the
// Coordinator load only when something is started.

import { applyTeamTasks, epicPlaybook } from './coordinate'
import { distillFormula } from './formulas'
import { primeText, beadDetail, indexBeads, type Bead } from './model'
import { resolveBeadId, type BeadOperation } from './operations'
import { applyToRepo, beadsRoot, changeBoard, readBoardFile, readFormulas, saveFormula } from './store'
import type { BeadsMutation, BeadsSessionRef, BeadsSnapshot, PluginBeadsService } from '../plugins/beads'

const TEAM_SYNC_MS = 5000
const synced = new Map<string, number>()

async function syncTeams(repoRoot: string, issues: readonly Bead[]) {
  const runs = [...new Set(issues.filter((bead) => bead.run && bead.status !== 'closed').map((bead) => bead.run!.runId))]
  if (!runs.length || Date.now() - (synced.get(repoRoot) ?? 0) < TEAM_SYNC_MS) return
  synced.set(repoRoot, Date.now())
  // Read-only: browsing a board must never load the Coordinator or claim a run.
  const ledger = await import('../coordinatorLedger')
  const db = await ledger.openCoordinationLedgerReadOnly()
  if (!db) return
  const tasks = runs.flatMap((runId) => ledger.readSnapshotTasksSync(db, runId))
  const probe = structuredClone((await readBoardFile(repoRoot))!)
  if (applyTeamTasks(probe, tasks))
    await changeBoard(repoRoot, (board) => {
      applyTeamTasks(board, tasks)
    })
}

async function snapshot(repoRoot: string): Promise<BeadsSnapshot> {
  const [board, formulas] = await Promise.all([readBoardFile(repoRoot), readFormulas(repoRoot)])
  return { repoRoot, exists: board !== null, board: board ?? { version: 1, prefix: 'bd', issues: [], events: [] }, ...formulas }
}

export async function readBeads(cwd: string): Promise<BeadsSnapshot> {
  const repoRoot = await beadsRoot(cwd)
  const board = await readBoardFile(repoRoot)
  if (board)
    await syncTeams(repoRoot, board.issues).catch(() => {
      /* the board still reads */
    })
  return snapshot(repoRoot)
}

export async function applyBeads(cwd: string, operation: BeadOperation, by: string): Promise<BeadsMutation> {
  const repoRoot = await beadsRoot(cwd)
  const { result } = await applyToRepo(repoRoot, operation, by)
  return { ...(await snapshot(repoRoot)), result }
}

/** Sends a turn nobody is watching; a failure is noted on the issue. */
function sendDetached(repoRoot: string, id: string, session: BeadsSessionRef, body: Record<string, unknown>): Promise<void> {
  return (async () => {
    const [backend, coordination, outcome] = await Promise.all([
      import('../sessionBackend'),
      import('../agentCoordination'),
      import('../schedules/turnOutcome'),
    ])
    const response = await coordination.withCooperativeInbox(session.sessionId, body, (next) =>
      backend.streamViewSessionTurn({ sessionId: session.sessionId, signal: new AbortController().signal, body: next, provider: session.provider as never }),
    )
    const failure = response.ok ? await outcome.drainTurnStream(response.body) : `HTTP ${response.status}`
    if (failure) throw new Error(failure)
  })().catch(async (error) => {
    const reason = error instanceof Error ? error.message : String(error)
    await applyToRepo(repoRoot, { type: 'comment', id, text: `The chat started on this issue failed: ${reason}`.slice(0, 1000) }, 'beads').catch(() => {})
    ;(await import('../brumbyAttention')).postBrumbyAttention({ sessionId: session.sessionId, title: `Beads ${id}: the chat failed`, detail: reason })
  })
}

async function newSession(repoRoot: string, provider: string): Promise<BeadsSessionRef> {
  const created = await (await import('../sessionBackend')).createNewViewSession({ provider: provider as never, cwd: repoRoot })
  return { sessionId: created.sessionId, provider: created.provider }
}

export function dispatchPrompt(bead: Bead, issues: readonly Bead[], repoRoot: string, session: BeadsSessionRef, command: string): string {
  return [
    `Work on Beads issue ${bead.id}: ${bead.title}`,
    '',
    beadDetail(bead, indexBeads(issues)),
    '',
    'It is claimed for this session. Close it with what you verified, or comment on it and release it if you cannot finish.',
    '',
    primeText(issues, { command, cwd: repoRoot, session }),
  ].join('\n')
}

/**
 * Waits for a turn started by a process with no one to ask. An approval it raises is
 * refused and noted on the issue: left alone it would hold the turn forever.
 */
export async function attendDispatch(cwd: string, id: string, session: BeadsSessionRef, turn: Promise<void>, say: (text: string) => void): Promise<void> {
  const [repoRoot, backend, permissions] = await Promise.all([beadsRoot(cwd), import('../sessionBackend'), import('../permissions')])
  const refused = new Set<string>()
  const timer = setInterval(() => {
    for (const running of backend.listViewRunningSessions()) {
      if (running.provider !== session.provider) continue
      for (const ask of permissions.extractPendingPermissions(running.pendingPermissions, { sessionId: running.sessionId, provider: running.provider })) {
        if (refused.has(ask.id)) continue
        refused.add(ask.id)
        const text = `Refused an approval nobody could answer here: ${ask.title}`.slice(0, 500)
        say(text)
        void backend
          .runViewSessionAction({
            sessionId: running.sessionId,
            provider: running.provider,
            body: { action: 'respondPermission', permissionId: ask.id, response: 'reject' },
          })
          .then(() => applyToRepo(repoRoot, { type: 'comment', id, text: `${text}. Dispatch from the app to approve it.` }, 'beads'))
          .catch((error) => say(`Could not refuse it: ${error instanceof Error ? error.message : String(error)}`))
      }
    }
  }, 1000)
  try {
    await turn
  } finally {
    clearInterval(timer)
  }
}

export async function dispatchBead(
  cwd: string,
  id: string,
  provider: string,
  command: string,
  /** For a caller that has to outlive the turn it started. */
  onTurn?: (turn: Promise<void>, session: BeadsSessionRef) => void,
): Promise<BeadsMutation & { session: BeadsSessionRef }> {
  const repoRoot = await beadsRoot(cwd)
  const before = await readBoardFile(repoRoot)
  if (!before) throw new Error('This repository has no Beads issues yet')
  const target = resolveBeadId(before, id)
  const state = indexBeads(before.issues).state.get(target.id)
  // Checked before a session exists, so a refused claim leaves no empty chat behind.
  if (state !== 'ready')
    throw new Error(`${target.id} is ${state === 'active' ? `already claimed by ${target.assignee ?? 'someone'}` : state}; only ready work can be dispatched`)
  const session = await newSession(repoRoot, provider)
  // Someone may claim it while the chat is being created.
  const { board, result } = await applyToRepo(repoRoot, { type: 'claim', id: target.id, session: { ...session, at: Date.now() } }, session.provider).catch(
    (error) => {
      throw new Error(`${error instanceof Error ? error.message : String(error)}. The new chat ${session.provider}:${session.sessionId} was left empty.`)
    },
  )
  const turn = sendDetached(repoRoot, target.id, session, {
    message: dispatchPrompt(
      board.issues.find((bead) => bead.id === target.id)!,
      board.issues,
      repoRoot,
      session,
      command,
    ),
    isPendingSession: true,
    cwd: repoRoot,
  })
  onTurn?.(turn, session)
  return { ...(await snapshot(repoRoot)), result, session }
}

export async function coordinateEpic(
  cwd: string,
  id: string,
  provider: string,
  existing?: BeadsSessionRef | null,
  onTurn?: (turn: Promise<void>, session: BeadsSessionRef) => void,
): Promise<BeadsMutation & { session: BeadsSessionRef }> {
  const repoRoot = await beadsRoot(cwd)
  const before = await readBoardFile(repoRoot)
  if (!before) throw new Error('This repository has no Beads issues yet')
  const epic = resolveBeadId(before, id)
  const playbook = epicPlaybook(before, epic.id)
  const session = existing ?? (await newSession(repoRoot, provider))
  const coordination = await import('../agentCoordination')
  await coordination.configureInteractiveCoordinator({
    sessionId: session.sessionId,
    provider: session.provider as never,
    cwd: repoRoot,
    autoContinue: true,
    useWorktrees: true,
  })
  const identity = await coordination.sessionCoordinatorIdentity(session.sessionId, session.provider as never)
  const started = await coordination.startInteractiveWorkflow(identity, { requestId: `beads-${epic.id}-${Date.now()}`, playbook })
  const count = playbook.phases.reduce((sum, phase) => sum + phase.tasks.length, 0)
  await changeBoard(repoRoot, (board) => {
    const target = resolveBeadId(board, epic.id),
      now = Date.now()
    target.run = { ...session, runId: identity.runId, at: now }
    target.sessions = [...target.sessions.filter((item) => item.sessionId !== session.sessionId), { ...session, at: now }]
    target.updatedAt = now
    board.events.push({ at: now, id: target.id, kind: 'updated', by: 'beads', note: `handed ${count} steps to a team` })
  })
  synced.delete(repoRoot)
  // A chat exists only once it has had a turn: without one the team's results have no lead to wake.
  if (!existing) {
    const turn = sendDetached(repoRoot, epic.id, session, {
      message: `You lead the Coordinator team working Beads epic ${epic.id}: ${epic.title}. Its ${count} steps are on the team board and teammates are started for you. Do not do the steps yourself. Reply with one sentence and end your turn; you will be woken with their results.`,
      isPendingSession: true,
      cwd: repoRoot,
    })
    onTurn?.(turn, session)
  }
  const message = `A Coordinator team is working ${epic.id} (${count} steps). The issues are updated from the team's board.${started.warnings.length ? ` ${started.warnings.join(' ')}` : ''}`
  return { ...(await snapshot(repoRoot)), result: { id: epic.id, message }, session }
}

export async function distillBead(cwd: string, id: string, name: string): Promise<BeadsMutation> {
  const repoRoot = await beadsRoot(cwd)
  const board = await readBoardFile(repoRoot)
  if (!board) throw new Error('This repository has no Beads issues yet')
  const target = resolveBeadId(board, id)
  const file = await saveFormula(repoRoot, distillFormula(board.issues, target.id, name.trim()))
  return { ...(await snapshot(repoRoot)), result: { id: target.id, message: `Saved ${file}` } }
}

export async function checkGates(cwd: string): Promise<BeadsMutation> {
  const repoRoot = await beadsRoot(cwd)
  const board = await readBoardFile(repoRoot)
  const gates = board?.issues.filter((bead) => bead.status !== 'closed' && bead.gate?.kind === 'gh:pr') ?? []
  const merged: string[] = [],
    problems: string[] = []
  if (gates.length) {
    const gh = await import('../github/ghRunner')
    for (const gate of gates.slice(0, 20)) {
      const response = await gh.runGh(repoRoot, ['pr', 'view', gate.gate!.ref!, '--json', 'state'])
      if (response.code !== 0) {
        problems.push(gh.ghFailure(response, 'gh failed').message)
        continue
      }
      if (gh.parseJson<{ state?: string }>(response.stdout, {}).state !== 'MERGED') continue
      await applyToRepo(repoRoot, { type: 'close', id: gate.id, reason: `pull request ${gate.gate!.ref} merged` }, 'gate')
      merged.push(gate.id)
    }
  }
  const message = !gates.length
    ? 'No pull request gates are open.'
    : `${merged.length} of ${gates.length} pull request gates opened.${problems[0] ? ` ${problems[0]}` : ''}`
  return { ...(await snapshot(repoRoot)), result: { ids: merged, message } }
}

/** How an agent runs the tracker from its shell. */
export function beadsCommand(env: NodeJS.ProcessEnv = process.env): string {
  const entry = env.BRUMBY_BIN
  return entry ? `node ${/^[\w./:-]+$/.test(entry) ? entry : JSON.stringify(entry)} beads` : 'brumby beads'
}

export const nativeBeads: PluginBeadsService = {
  read: (cwd) => readBeads(cwd),
  apply: (cwd, operation) => applyBeads(cwd, operation, 'you'),
  dispatch: (cwd, id, provider) => dispatchBead(cwd, id, provider, beadsCommand()),
  coordinate: (cwd, id, provider, session) => coordinateEpic(cwd, id, provider, session),
  distill: (cwd, id, name) => distillBead(cwd, id, name),
  checkGates: (cwd) => checkGates(cwd),
}
