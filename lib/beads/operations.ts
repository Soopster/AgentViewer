// Every change to a board, as one validated operation. The CLI, the API route, the
// agent tools and both views all go through here, so a rule holds for all of them.
// Pure: the store (./store.ts) supplies locking and persistence.

import {
  BEAD_STATUSES,
  BEAD_TYPES,
  DEP_TYPES,
  BLOCKING_DEP_TYPES,
  findCycle,
  indexBeads,
  type Bead,
  type BeadBoard,
  type BeadEvent,
  type BeadGate,
  type BeadSession,
  type BeadStatus,
  type BeadType,
  type DepType,
} from './model'
import { instantiateFormula, type Formula } from './formulas'

export const BEADS_ISSUE_LIMIT = 4000
export const BEADS_EVENT_LIMIT = 3000

export type NewBead = {
  title: string
  description?: string
  type?: BeadType
  priority?: number
  labels?: string[]
  parent?: string
  blockedBy?: string[]
  discoveredFrom?: string
  gate?: BeadGate
  ephemeral?: boolean
}
export type BeadPatch = {
  title?: string
  description?: string
  type?: BeadType
  priority?: number
  labels?: string[]
  assignee?: string | null
  parent?: string | null
  status?: BeadStatus
}
export type BeadOperation =
  | ({ type: 'create'; session?: BeadSession } & { issue: NewBead })
  | { type: 'update'; id: string; patch: BeadPatch }
  | { type: 'claim'; id: string; session?: BeadSession; force?: boolean }
  | { type: 'release'; id: string }
  | { type: 'close'; id: string; reason?: string; failed?: boolean; session?: BeadSession }
  | { type: 'reopen'; id: string }
  | { type: 'defer'; id: string; until?: number }
  | { type: 'comment'; id: string; text: string }
  | { type: 'dep-add'; id: string; on: string; dep?: DepType }
  | { type: 'dep-remove'; id: string; on: string }
  | { type: 'link'; id: string; session: BeadSession }
  | { type: 'remove'; id: string }
  | { type: 'pour'; formula: string; vars?: Record<string, string>; parent?: string; wisp?: boolean }
  /** Replace a finished molecule's children with a written digest on its root. */
  | { type: 'squash'; id: string; summary: string }
  /** Delete a molecule and its children without a trace. */
  | { type: 'burn'; id: string }
  /** Memory decay: shrink old closed issues to a one-line summary. */
  | { type: 'compact'; olderThanDays: number }

export type BeadContext = { by: string; now: number; formulas?: readonly Formula[] }
export type BeadResult = { id?: string; ids?: string[]; message: string }

const clip = (value: unknown, limit: number) =>
  typeof value === 'string'
    ? value
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g, '')
        .slice(0, limit)
        .trim()
    : ''
const oneLine = (value: unknown, limit: number) => clip(value, limit).replace(/\s+/g, ' ')
const priorityOf = (value: unknown, fallback: number) => {
  if (value === undefined) return fallback
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 4) throw new Error('Priority is a whole number from 0 (critical) to 4 (backlog)')
  return value as number
}
const labelsOf = (value: unknown) =>
  Array.isArray(value) ? [...new Set(value.map((item) => oneLine(item, 40).replace(/^#/, '')).filter(Boolean))].slice(0, 12) : []
const typeOf = (value: unknown, fallback: BeadType) => {
  if (value === undefined) return fallback
  if (!(BEAD_TYPES as readonly unknown[]).includes(value)) throw new Error(`Unknown issue type "${String(value)}": use ${BEAD_TYPES.join(', ')}`)
  return value as BeadType
}
const sessionOf = (value: unknown): BeadSession | undefined => {
  const raw = value as Partial<BeadSession> | undefined
  const provider = oneLine(raw?.provider, 60),
    sessionId = oneLine(raw?.sessionId, 200)
  return provider && sessionId ? { provider, sessionId, at: typeof raw?.at === 'number' ? raw.at : Date.now() } : undefined
}

/** Accepts a full id or an unambiguous prefix, with or without the board prefix. */
export function resolveBeadId(board: BeadBoard, value: unknown): Bead {
  const wanted = oneLine(value, 80).toLowerCase().replace(/^@/, '')
  if (!wanted) throw new Error('An issue id is required')
  const exact = board.issues.find((bead) => bead.id === wanted || bead.id === `${board.prefix}-${wanted}`)
  if (exact) return exact
  const found = board.issues.filter((bead) => bead.id.startsWith(wanted) || bead.id.startsWith(`${board.prefix}-${wanted}`))
  if (found.length === 1) return found[0]!
  throw new Error(
    found.length
      ? `"${wanted}" matches ${found.length} issues: ${found
          .slice(0, 5)
          .map((bead) => bead.id)
          .join(', ')}`
      : `No issue "${wanted}"`,
  )
}

function hashId(board: BeadBoard, seed: string): string {
  let hash = 2166136261
  for (let at = 0; at < seed.length; at++) hash = Math.imul(hash ^ seed.charCodeAt(at), 16777619) >>> 0
  const random = Math.floor(Math.random() * 0xffffffff)
  const full = ((hash ^ random) >>> 0).toString(16).padStart(8, '0')
  const taken = new Set(board.issues.map((bead) => bead.id))
  for (let length = 4; length <= 8; length++) {
    const id = `${board.prefix}-${full.slice(0, length)}`
    if (!taken.has(id)) return id
  }
  return hashId(board, `${seed}.`)
}

function childId(board: BeadBoard, parent: string): string {
  const taken = new Set([...board.issues.map((bead) => bead.id), ...board.events.map((event) => event.id)])
  let at = 1
  while (taken.has(`${parent}.${at}`)) at++
  return `${parent}.${at}`
}

const record = (board: BeadBoard, context: BeadContext, id: string, kind: BeadEvent['kind'], note?: string) => {
  board.events.push({ at: context.now, id, kind, by: context.by, ...(note ? { note: note.slice(0, 200) } : {}) })
  if (board.events.length > BEADS_EVENT_LIMIT) board.events.splice(0, board.events.length - BEADS_EVENT_LIMIT)
}
const touch = (bead: Bead, context: BeadContext) => {
  bead.updatedAt = context.now
}
const link = (bead: Bead, session: BeadSession | undefined) => {
  if (!session) return
  bead.sessions = [...bead.sessions.filter((item) => item.sessionId !== session.sessionId), session].slice(-20)
}

function addDep(board: BeadBoard, bead: Bead, on: Bead, type: DepType) {
  if (on.id === bead.id) throw new Error('An issue cannot depend on itself')
  if ((BLOCKING_DEP_TYPES as readonly string[]).includes(type)) {
    const cycle = findCycle(board.issues, bead.id, on.id)
    if (cycle) throw new Error(`That dependency would make a cycle: ${cycle.join(' → ')}`)
  }
  bead.deps = [...bead.deps.filter((dep) => dep.on !== on.id), { on: on.id, type }]
}

export function createBead(board: BeadBoard, input: NewBead, context: BeadContext, session?: BeadSession): Bead {
  if (board.issues.length >= BEADS_ISSUE_LIMIT) throw new Error(`The board holds ${BEADS_ISSUE_LIMIT} issues. Compact or remove closed ones first.`)
  const title = oneLine(input.title, 200)
  if (!title) throw new Error('An issue needs a title')
  const parent = input.parent ? resolveBeadId(board, input.parent) : undefined
  const blockers = (input.blockedBy ?? []).map((id) => resolveBeadId(board, id))
  const origin = input.discoveredFrom ? resolveBeadId(board, input.discoveredFrom) : undefined
  const type = typeOf(input.type, input.gate ? 'gate' : 'task')
  if (type === 'gate' && !input.gate) throw new Error('A gate needs a kind: human, timer or gh:pr')
  if (input.gate?.kind === 'timer' && !Number.isFinite(input.gate.until)) throw new Error('A timer gate needs a time')
  if (input.gate?.kind === 'gh:pr' && !/^(\d+|https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+)$/.test(input.gate.ref ?? ''))
    throw new Error('A gh:pr gate needs a pull request number or URL')
  if (input.gate && !['human', 'timer', 'gh:pr'].includes(input.gate.kind)) throw new Error('Gate kind is human, timer or gh:pr')
  const bead: Bead = {
    id: parent ? childId(board, parent.id) : hashId(board, `${title}\n${context.now}\n${board.issues.length}`),
    title,
    description: clip(input.description, 8000),
    type,
    status: 'open',
    priority: priorityOf(input.priority, 2),
    labels: labelsOf(input.labels),
    ...(parent ? { parent: parent.id } : {}),
    deps: [],
    comments: [],
    sessions: [],
    ...(input.gate
      ? {
          gate: {
            kind: input.gate.kind,
            ...(input.gate.until !== undefined ? { until: input.gate.until } : {}),
            ...(input.gate.ref ? { ref: input.gate.ref } : {}),
          },
        }
      : {}),
    createdAt: context.now,
    updatedAt: context.now,
    createdBy: context.by,
    ...(input.ephemeral ? { ephemeral: true } : {}),
  }
  board.issues.push(bead)
  for (const blocker of blockers) addDep(board, bead, blocker, 'blocks')
  if (origin) addDep(board, bead, origin, 'discovered-from')
  link(bead, session)
  record(board, context, bead.id, 'created', title)
  return bead
}

function close(board: BeadBoard, bead: Bead, context: BeadContext, reason: string, failed: boolean) {
  bead.status = 'closed'
  delete bead.claimedBy
  bead.closedAt = context.now
  bead.closedBy = context.by
  bead.failed = failed || undefined
  if (reason) bead.closeReason = reason
  delete bead.deferUntil
  touch(bead, context)
  record(board, context, bead.id, 'closed', reason)
  // A poured molecule closes itself when its last step does.
  const parent = bead.parent ? board.issues.find((item) => item.id === bead.parent) : undefined
  if (
    parent?.formula &&
    parent.status !== 'closed' &&
    !parent.assignee &&
    board.issues.filter((item) => item.parent === parent.id).every((item) => item.status === 'closed') &&
    !indexBeads(board.issues, context.now).blockers.get(parent.id)!.length
  )
    close(board, parent, context, 'all steps complete', false)
}

const descendants = (board: BeadBoard, id: string): Bead[] =>
  board.issues.filter((item) => item.parent === id).flatMap((item) => [item, ...descendants(board, item.id)])
function removeBeads(board: BeadBoard, ids: Set<string>, context: BeadContext) {
  board.issues = board.issues.filter((bead) => !ids.has(bead.id))
  for (const bead of board.issues) bead.deps = bead.deps.filter((dep) => !ids.has(dep.on))
  for (const id of ids) record(board, context, id, 'removed')
}

const BEAD_ID = /^[a-z]{1,8}-[a-z0-9]+(\.\d+)*$/

/**
 * Adds exported issues the board does not already hold. A file is not an operation, so
 * every rule an operation enforces is checked here: a throw leaves the caller to discard the board.
 */
export function importBeads(board: BeadBoard, values: readonly unknown[], context: BeadContext): number {
  const known = new Set(board.issues.map((bead) => bead.id))
  const added = values.flatMap((value, at) => {
    const raw = value as Partial<Bead> | null
    const fail = (why: string): never => {
      throw new Error(`Issue ${at + 1}${typeof raw?.id === 'string' ? ` (${raw.id.slice(0, 40)})` : ''}: ${why}`)
    }
    if (!raw || typeof raw.id !== 'string' || !BEAD_ID.test(raw.id) || typeof raw.title !== 'string' || !oneLine(raw.title, 200)) fail('is not an issue')
    const source = raw as Bead
    if (known.has(source.id)) return []
    known.add(source.id)
    if (source.status !== undefined && !(BEAD_STATUSES as readonly unknown[]).includes(source.status)) fail(`status is one of ${BEAD_STATUSES.join(', ')}`)
    const deps = Array.isArray(source.deps) ? source.deps : []
    if (deps.some((dep) => typeof dep?.on !== 'string' || !(DEP_TYPES as readonly unknown[]).includes(dep.type)))
      fail(`dependency type is one of ${DEP_TYPES.join(', ')}`)
    const bead: Bead = {
      ...source,
      title: oneLine(source.title, 200),
      description: clip(source.description, 8000),
      type: typeOf(source.type, 'task'),
      status: source.status ?? 'open',
      priority: priorityOf(source.priority, 2),
      labels: labelsOf(source.labels),
      assignee: oneLine(source.assignee, 80) || undefined,
      deps,
      comments: (Array.isArray(source.comments) ? source.comments : [])
        .map((item) => ({ at: Number(item?.at) || context.now, by: oneLine(item?.by, 80), text: clip(item?.text, 4000) }))
        .filter((item) => item.text)
        .slice(-100),
      sessions: (Array.isArray(source.sessions) ? source.sessions : []).flatMap((item) => sessionOf(item) ?? []).slice(-20),
      createdAt: Number(source.createdAt) || context.now,
      updatedAt: Number(source.updatedAt) || context.now,
      createdBy: oneLine(source.createdBy, 80) || context.by,
    }
    return [bead]
  })
  if (board.issues.length + added.length > BEADS_ISSUE_LIMIT)
    throw new Error(`The board holds ${BEADS_ISSUE_LIMIT} issues. Compact or remove closed ones first.`)
  const edges = added.map((bead) => ({ bead, parent: bead.parent, deps: bead.deps }))
  for (const { bead } of edges) {
    delete bead.parent
    bead.deps = []
    board.issues.push(bead)
  }
  // Edges go in one at a time, each checked against those already there.
  for (const { bead, parent, deps } of edges) {
    if (typeof parent === 'string' && parent) {
      if (parent === bead.id || findCycle(board.issues, bead.id, parent)) throw new Error(`${bead.id}: parent ${parent} would make a cycle`)
      bead.parent = parent
    }
    for (const dep of deps) {
      if ((BLOCKING_DEP_TYPES as readonly string[]).includes(dep.type) && (dep.on === bead.id || findCycle(board.issues, bead.id, dep.on)))
        throw new Error(`${bead.id}: depending on ${dep.on} would make a cycle`)
      bead.deps.push({ on: dep.on, type: dep.type })
    }
  }
  for (const { bead } of edges) record(board, context, bead.id, 'created', bead.title)
  return added.length
}

/** Mutates `board` in place. Throws, leaving the caller to discard the board, on anything invalid. */
export function applyBeadOperation(board: BeadBoard, operation: BeadOperation, context: BeadContext): BeadResult {
  switch (operation.type) {
    case 'create': {
      const bead = createBead(board, operation.issue, context, sessionOf(operation.session))
      return { id: bead.id, message: `Created ${bead.id}: ${bead.title}` }
    }
    case 'update': {
      const bead = resolveBeadId(board, operation.id),
        patch = operation.patch ?? {}
      if (patch.status !== undefined) {
        if (!(BEAD_STATUSES as readonly string[]).includes(patch.status)) throw new Error(`Status is one of ${BEAD_STATUSES.join(', ')}`)
        if (patch.status === 'closed') close(board, bead, context, '', false)
        else {
          bead.status = patch.status
          delete bead.claimedBy
          delete bead.closedAt
          delete bead.closedBy
          delete bead.closeReason
          delete bead.failed
          if (patch.status !== 'deferred') delete bead.deferUntil
        }
      }
      if (patch.title !== undefined) {
        const title = oneLine(patch.title, 200)
        if (!title) throw new Error('An issue needs a title')
        bead.title = title
      }
      if (patch.description !== undefined) bead.description = clip(patch.description, 8000)
      if (patch.type !== undefined) bead.type = typeOf(patch.type, bead.type)
      if (patch.priority !== undefined) bead.priority = priorityOf(patch.priority, bead.priority)
      if (patch.labels !== undefined) bead.labels = labelsOf(patch.labels)
      if (patch.assignee !== undefined) {
        delete bead.claimedBy
        const name = oneLine(patch.assignee, 80)
        if (name) bead.assignee = name
        else delete bead.assignee
      }
      if (patch.parent !== undefined) {
        if (!patch.parent) delete bead.parent
        else {
          const parent = resolveBeadId(board, patch.parent)
          if (parent.id === bead.id || findCycle(board.issues, bead.id, parent.id)) throw new Error('That parent would make a cycle')
          bead.parent = parent.id
        }
      }
      touch(bead, context)
      if (patch.status !== 'closed') record(board, context, bead.id, 'updated')
      return { id: bead.id, message: `Updated ${bead.id}` }
    }
    case 'claim': {
      const bead = resolveBeadId(board, operation.id),
        index = indexBeads(board.issues, context.now),
        state = index.state.get(bead.id)
      if (state === 'closed') throw new Error(`${bead.id} is closed; reopen it first`)
      if (bead.type === 'gate') throw new Error(`${bead.id} is a gate; resolve it by closing it`)
      const session = sessionOf(operation.session)
      const elsewhere = !!bead.claimedBy && bead.claimedBy !== session?.sessionId
      if (bead.status === 'in_progress' && bead.assignee && (bead.assignee !== context.by || elsewhere) && !operation.force)
        throw new Error(`${bead.id} is already claimed by ${bead.assignee}${elsewhere ? ` in session ${bead.claimedBy}` : ''}`)
      if (!operation.force && state !== 'ready' && state !== 'active')
        throw new Error(state === 'deferred' ? `${bead.id} is deferred` : `${bead.id} is blocked by ${index.blockers.get(bead.id)!.join(', ')}`)
      bead.status = 'in_progress'
      bead.assignee = context.by
      delete bead.deferUntil
      if (session) bead.claimedBy = session.sessionId
      else delete bead.claimedBy
      link(bead, session)
      touch(bead, context)
      record(board, context, bead.id, 'claimed')
      return { id: bead.id, message: `${context.by} claimed ${bead.id}: ${bead.title}` }
    }
    case 'release': {
      const bead = resolveBeadId(board, operation.id)
      if (bead.status === 'closed') throw new Error(`${bead.id} is closed`)
      bead.status = 'open'
      delete bead.assignee
      delete bead.claimedBy
      touch(bead, context)
      record(board, context, bead.id, 'updated', 'released')
      return { id: bead.id, message: `Released ${bead.id}` }
    }
    case 'close': {
      const bead = resolveBeadId(board, operation.id)
      if (bead.status === 'closed') return { id: bead.id, message: `${bead.id} was already closed` }
      link(bead, sessionOf(operation.session))
      const before = new Set(indexBeads(board.issues, context.now).dependents.get(bead.id) ?? [])
      close(board, bead, context, clip(operation.reason, 2000), operation.failed === true)
      const after = indexBeads(board.issues, context.now)
      const unblocked = [...before].filter((id) => after.state.get(id) === 'ready')
      return { id: bead.id, ids: unblocked, message: `Closed ${bead.id}${unblocked.length ? `; now ready: ${unblocked.join(', ')}` : ''}` }
    }
    case 'reopen': {
      const bead = resolveBeadId(board, operation.id)
      bead.status = 'open'
      delete bead.closedAt
      delete bead.closedBy
      delete bead.closeReason
      delete bead.failed
      delete bead.assignee
      delete bead.claimedBy
      delete bead.deferUntil
      if (bead.gate?.kind === 'timer') bead.gate = { kind: 'human' }
      touch(bead, context)
      record(board, context, bead.id, 'reopened')
      return { id: bead.id, message: `Reopened ${bead.id}` }
    }
    case 'defer': {
      const bead = resolveBeadId(board, operation.id)
      if (bead.status === 'closed') throw new Error(`${bead.id} is closed`)
      bead.status = 'deferred'
      if (Number.isFinite(operation.until)) {
        bead.deferUntil = operation.until
        bead.status = 'open'
      } else delete bead.deferUntil
      touch(bead, context)
      record(board, context, bead.id, 'deferred')
      return { id: bead.id, message: `Deferred ${bead.id}${bead.deferUntil ? ` until ${new Date(bead.deferUntil).toISOString().slice(0, 10)}` : ''}` }
    }
    case 'comment': {
      const bead = resolveBeadId(board, operation.id),
        text = clip(operation.text, 4000)
      if (!text) throw new Error('A comment needs text')
      bead.comments = [...bead.comments, { at: context.now, by: context.by, text }].slice(-100)
      touch(bead, context)
      record(board, context, bead.id, 'commented', text)
      return { id: bead.id, message: `Commented on ${bead.id}` }
    }
    case 'dep-add': {
      const bead = resolveBeadId(board, operation.id),
        on = resolveBeadId(board, operation.on),
        type = operation.dep ?? 'blocks'
      if (!(DEP_TYPES as readonly string[]).includes(type)) throw new Error(`Dependency type is one of ${DEP_TYPES.join(', ')}`)
      addDep(board, bead, on, type)
      touch(bead, context)
      record(board, context, bead.id, 'updated', `${type} ${on.id}`)
      return { id: bead.id, message: `${bead.id} now depends on ${on.id} (${type})` }
    }
    case 'dep-remove': {
      const bead = resolveBeadId(board, operation.id),
        on = resolveBeadId(board, operation.on)
      if (!bead.deps.some((dep) => dep.on === on.id)) throw new Error(`${bead.id} does not depend on ${on.id}`)
      bead.deps = bead.deps.filter((dep) => dep.on !== on.id)
      touch(bead, context)
      record(board, context, bead.id, 'updated', `removed dependency ${on.id}`)
      return { id: bead.id, message: `Removed ${bead.id} → ${on.id}` }
    }
    case 'link': {
      const bead = resolveBeadId(board, operation.id),
        session = sessionOf(operation.session)
      if (!session) throw new Error('A session needs a provider and an id')
      link(bead, session)
      touch(bead, context)
      return { id: bead.id, message: `Linked ${bead.id} to ${session.provider}:${session.sessionId}` }
    }
    case 'remove': {
      const bead = resolveBeadId(board, operation.id)
      const ids = new Set([bead.id, ...descendants(board, bead.id).map((item) => item.id)])
      removeBeads(board, ids, context)
      return { message: `Removed ${bead.id}${ids.size > 1 ? ` and ${ids.size - 1} children` : ''}` }
    }
    case 'pour': {
      const formula = context.formulas?.find((item) => item.formula === operation.formula)
      if (!formula)
        throw new Error(`No formula "${operation.formula}". Available: ${(context.formulas ?? []).map((item) => item.formula).join(', ') || 'none'}`)
      const ids = instantiateFormula(board, formula, operation.vars ?? {}, context, { parent: operation.parent, wisp: operation.wisp })
      return { id: ids[0], ids, message: `Poured ${formula.formula} as ${ids[0]} with ${ids.length - 1} steps` }
    }
    case 'squash': {
      const root = resolveBeadId(board, operation.id),
        kids = descendants(board, root.id),
        summary = clip(operation.summary, 4000)
      if (!kids.length) throw new Error(`${root.id} has no children to squash`)
      if (!summary) throw new Error('Squashing needs a summary of what the steps produced')
      if (kids.some((kid) => kid.status !== 'closed')) throw new Error('Close every child before squashing')
      root.description = clip(`${root.description}\n\nDigest of ${kids.length} steps:\n${summary}`, 8000)
      removeBeads(board, new Set(kids.map((kid) => kid.id)), context)
      if (root.status !== 'closed') close(board, root, context, 'squashed', false)
      return { id: root.id, message: `Squashed ${kids.length} steps into ${root.id}` }
    }
    case 'burn': {
      const root = resolveBeadId(board, operation.id)
      if (!root.formula && !root.ephemeral) throw new Error('Only a molecule or wisp can be burned; use remove for an ordinary issue')
      const ids = new Set([root.id, ...descendants(board, root.id).map((item) => item.id)])
      removeBeads(board, ids, context)
      return { message: `Burned ${root.id} (${ids.size} issues)` }
    }
    case 'compact': {
      if (!Number.isFinite(operation.olderThanDays) || operation.olderThanDays < 1) throw new Error('Compaction needs an age in days, at least 1')
      const cutoff = context.now - operation.olderThanDays * 86_400_000
      let count = 0
      for (const bead of board.issues) {
        if (bead.status !== 'closed' || (bead.closedAt ?? context.now) > cutoff || (!bead.comments.length && bead.description.length <= 200)) continue
        bead.description = bead.description.replace(/\s+/g, ' ').slice(0, 200)
        bead.comments = []
        count++
      }
      return { message: `Compacted ${count} closed issues` }
    }
    default:
      throw new Error(`Unknown operation "${String((operation as { type?: unknown }).type)}"`)
  }
}
