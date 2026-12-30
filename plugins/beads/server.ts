import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBehaviorModule, PluginToolHandler } from '../../lib/plugins/behavior'
import { resolveTurnCwd } from '../../lib/project-memory/service'
import { beadDetail, beadLine, BEADS_CONTEXT_TAG, indexBeads, primeText, readyBeads, searchBeads, type BeadBoard } from '../../lib/beads/model'
import { resolveBeadId, type BeadOperation } from '../../lib/beads/operations'
import { applyToRepo, beadsRoot, hasBoard, readBoardFile } from '../../lib/beads/store'
import { beadsCommand, readBeads } from '../../lib/beads/service'
import { claimReminder, compactedSince, silentClaims, turnAwaitsPerson } from '../../lib/beads/session'

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined)
async function rootFor(args: Record<string, unknown>, cwd?: string) {
  const project = text(args.project) ?? cwd
  if (!project) throw new Error('No repository is known for this call: pass "project" as an absolute path')
  return beadsRoot(project)
}
const boardFor = async (args: Record<string, unknown>, cwd?: string): Promise<BeadBoard> => (await readBeads(await rootFor(args, cwd))).board
type Caller = Parameters<PluginToolHandler>[1]
// An in-app agent's own session is linked to what it files or claims; an outside caller has none.
const change = async (args: Record<string, unknown>, caller: Caller, operation: BeadOperation) => {
  const session = caller.session ? { provider: caller.session.provider, sessionId: caller.session.sessionId, at: Date.now() } : undefined
  const linked = session && (operation.type === 'claim' || operation.type === 'create') ? { ...operation, session } : operation
  return (await applyToRepo(await rootFor(args, caller.cwd), linked, text(args.as) ?? caller.session?.provider ?? 'agent')).result.message
}

const tools: Record<string, PluginToolHandler> = {
  async ready(args, { cwd }) {
    const board = await boardFor(args, cwd),
      index = indexBeads(board.issues)
    const ready = readyBeads(board.issues, index).slice(0, typeof args.limit === 'number' ? args.limit : 15)
    return (
      ready.map((bead) => beadLine(bead, index)).join('\n') ||
      (board.issues.length
        ? 'Nothing is ready: everything open is blocked, claimed, deferred or waiting on a gate.'
        : 'No issues yet. Create one with beads_create.')
    )
  },
  async list(args, { cwd }) {
    const board = await boardFor(args, cwd),
      index = indexBeads(board.issues)
    const found = searchBeads(board.issues, text(args.query) ?? '').filter((bead) => args.all === true || index.state.get(bead.id) !== 'closed')
    return (
      found
        .slice(0, 80)
        .map((bead) => beadLine(bead, index))
        .join('\n') + (found.length > 80 ? `\n…and ${found.length - 80} more; narrow the query.` : '') || 'No matching issues.'
    )
  },
  async show(args, { cwd }) {
    const board = await boardFor(args, cwd)
    return beadDetail(resolveBeadId(board, args.id), indexBeads(board.issues))
  },
  create: (args, caller) =>
    change(args, caller, {
      type: 'create',
      issue: {
        title: String(args.title),
        description: text(args.description),
        type: args.type as never,
        priority: args.priority as number | undefined,
        parent: text(args.parent),
        blockedBy: text(args.blocked_by)
          ?.split(',')
          .map((item) => item.trim())
          .filter(Boolean),
        discoveredFrom: text(args.discovered_from),
      },
    }),
  claim: (args, caller) => change(args, caller, { type: 'claim', id: String(args.id) }),
  close: (args, caller) => change(args, caller, { type: 'close', id: String(args.id), reason: String(args.reason), failed: args.failed === true }),
  comment: (args, caller) => change(args, caller, { type: 'comment', id: String(args.id), text: String(args.text) }),
  depend: (args, caller) => change(args, caller, { type: 'dep-add', id: String(args.id), on: String(args.on), dep: args.kind as never }),
  release: (args, caller) => change(args, caller, { type: 'release', id: String(args.id) }),
  pour: (args, caller) =>
    change(args, caller, {
      type: 'pour',
      formula: String(args.formula),
      wisp: args.wisp === true,
      vars: text(args.name) ? { name: String(args.name), version: String(args.name) } : {},
    }),
}

// A session is briefed once per process, again when its linked issues change, and again
// after its context is compacted (the instructions may not have survived).
const briefed = new Map<string, { linked: string; at: number }>()
const roots = new Map<string, string>()
const reminded = new Set<string>()
const remember = <T>(map: Map<string, T>, key: string, value: T) => {
  map.set(key, value)
  if (map.size > 500) map.delete(map.keys().next().value!)
}

export const behavior: PluginBehaviorModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'beads',
  // Quiet until a repository has a board: Beads is opted into by filing an issue.
  async beforeTurn(context) {
    const message = context.body.message
    const { provider, sessionId } = context.target
    const key = `${provider}:${sessionId}`
    if (typeof message === 'string' && /^\s*\/compact\b/.test(message)) briefed.delete(key)
    if (typeof message !== 'string' || !message.trim() || /^\s*[/!]/.test(message)) return
    const cwd = await resolveTurnCwd(context.target, context.body.cwd)
    if (!cwd) return
    const root = await beadsRoot(cwd)
    remember(roots, key, root)
    // A dispatched issue arrives already briefed.
    if (message.includes(`<${BEADS_CONTEXT_TAG}>`)) return
    if (!hasBoard(root)) return
    const board = await readBoardFile(root)
    if (!board?.issues.some((bead) => bead.status !== 'closed')) return
    const linked = board.issues
      .filter((bead) => bead.status !== 'closed' && bead.sessions.some((item) => item.sessionId === sessionId))
      .map((bead) => bead.id)
      .sort()
      .join()
    if (briefed.get(key)?.linked === linked) return
    remember(briefed, key, { linked, at: Date.now() })
    return {
      action: 'patch',
      body: { message: `${message}\n\n${primeText(board.issues, { command: beadsCommand(), cwd, session: { provider, sessionId } })}` },
    }
  },
  // One follow-up per claim, so a claim left silent is closed, explained or given back.
  async afterTurn({ target, readMessages, followUps }) {
    const key = `${target.provider}:${target.sessionId}`
    const cwd = roots.get(key) ?? (await resolveTurnCwd(target, undefined))
    if (!cwd) return
    const root = roots.get(key) ?? (await beadsRoot(cwd))
    if (!hasBoard(root)) return
    const entry = briefed.get(key)
    const claims = silentClaims((await readBoardFile(root))!, target.sessionId).filter((claim) => !reminded.has(`${key}:${claim.bead.id}:${claim.claimedAt}`))
    if (!entry && !claims.length) return
    const messages = await readMessages(200)
    if (entry && compactedSince(messages, entry.at)) briefed.delete(key)
    if (!claims.length || followUps > 0 || process.env.BRUMBY_BEADS_REMIND === '0' || turnAwaitsPerson(messages)) return
    for (const claim of claims) reminded.add(`${key}:${claim.bead.id}:${claim.claimedAt}`)
    return { action: 'follow-up', message: claimReminder(claims, beadsCommand()) }
  },
  tools,
}
