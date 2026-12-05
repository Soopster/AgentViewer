import { createHash, randomInt, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { withFileLock } from '../fileLock'
import type { PluginTurnTarget } from '../plugins/behavior'
import { CARE_COOLDOWN, CHECK_KINDS, CHECK_REACTIONS, INTERACTION_COOLDOWN, PAT_WINDOW, type CareAction, type CheckKind, type PetSnapshot } from './model'
import { EMPTY_TRAITS } from './traits'

const timestamp = z.number().int().nonnegative()
const digestSchema = z.string().regex(/^[a-f0-9]{64}$/)
const stateSchema = z.object({
  version: z.literal(1),
  hatchedAt: timestamp,
  xp: timestamp,
  lastReaction: z.object({
    kind: z.enum(['hatch', 'feed', 'play', 'turn', 'interaction', 'pass', 'fail', 'recovery']),
    at: timestamp,
    check: z.enum(CHECK_KINDS).optional(),
  }),
  nextFeedAt: timestamp,
  nextPlayAt: timestamp,
  profileSeed: z.number().int().min(0).max(0xffffff).optional(),
  muted: z.boolean().optional(),
  lastPatAt: timestamp.optional(),
  traits: z.object({ company: timestamp, curiosity: timestamp, craft: timestamp, grit: timestamp, bond: timestamp }).optional(),
  lastCheck: z.object({ kind: z.enum(CHECK_REACTIONS), at: timestamp, check: z.enum(CHECK_KINDS) }).optional(),
  lastInteractionAt: timestamp,
  receipts: z.array(digestSchema).max(1024),
  failedChecks: z.array(digestSchema).max(256),
})
type State = z.infer<typeof stateSchema>
export type ObservedCheck = { kind: CheckKind; command: string; passed: boolean }
export type ObservedTurn = { id: string; startedAt: number; checks: readonly ObservedCheck[] }

function digest(parts: readonly string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}
function snapshot(state: State | null): PetSnapshot {
  if (!state) return null
  const { hatchedAt, xp, lastReaction, nextFeedAt, nextPlayAt, profileSeed, muted, lastPatAt, traits, lastCheck } = state
  return { hatchedAt, xp, lastReaction, nextFeedAt, nextPlayAt, profileSeed, muted, lastPatAt, traits, lastCheck }
}

export function createPetStore(file: string, now = Date.now) {
  async function read(): Promise<State | null> {
    try { return stateSchema.parse(JSON.parse(await readFile(file, 'utf8'))) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }
  async function update(change: (state: State | null, at: number) => State | null, signal?: AbortSignal) {
    signal?.throwIfAborted()
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
    return withFileLock(file, async () => {
      const before = await read()
      signal?.throwIfAborted()
      const after = change(before, now())
      if (after && after !== before) {
        const temporary = `${file}.${randomUUID()}.tmp`
        try {
          await writeFile(temporary, JSON.stringify(after), { mode: 0o600 })
          signal?.throwIfAborted()
          await rename(temporary, file)
        } finally { await rm(temporary, { force: true }) }
      }
      return snapshot(after)
    })
  }
  return {
    read: async () => snapshot(await read()),
    act: (action: CareAction, signal?: AbortSignal) => update((state, at) => {
      if (action === 'hatch') return state ?? { version: 1, hatchedAt: at, xp: 0, lastReaction: { kind: 'hatch', at },
        profileSeed: randomInt(0x1000000), nextFeedAt: 0, nextPlayAt: 0, lastInteractionAt: 0, receipts: [], failedChecks: [] }
      if (!state) return null
      if (action === 'mute' || action === 'unmute') {
        const muted = action === 'mute'
        return muted === !!state.muted ? state : { ...state, muted }
      }
      if (action === 'pat') {
        return state.lastPatAt !== undefined && at - state.lastPatAt < PAT_WINDOW ? state : { ...state, lastPatAt: at }
      }
      const cooldown = action === 'feed' ? 'nextFeedAt' : 'nextPlayAt'
      if (at < state[cooldown]) return state
      const traits = state.traits ?? EMPTY_TRAITS
      return { ...state, xp: state.xp + 2, lastReaction: { kind: action, at }, [cooldown]: at + CARE_COOLDOWN,
        traits: { ...traits, bond: traits.bond + 1 } }
    }, signal),
    interaction: (observedAt: number, signal: AbortSignal) => update((state, at) => {
      if (!state || observedAt < state.hatchedAt || state.lastInteractionAt > 0 && observedAt < state.lastInteractionAt + INTERACTION_COOLDOWN) return state
      const traits = state.traits ?? EMPTY_TRAITS
      return { ...state, xp: state.xp + 1, lastReaction: { kind: 'interaction', at }, lastInteractionAt: observedAt,
        traits: { ...traits, curiosity: traits.curiosity + 1 } }
    }, signal),
    turn: (target: PluginTurnTarget, turn: ObservedTurn, signal: AbortSignal) => update((state, at) => {
      if (!state || turn.startedAt < state.hatchedAt) return state
      const scope = [target.provider, target.providerInstanceId ?? target.provider, target.sessionId]
      const receipt = digest([...scope, turn.id])
      if (state.receipts.includes(receipt)) return state
      const failures = new Set(state.failedChecks)
      const rewards = new Map<CheckKind, number>()
      const failuresThisTurn = new Map<string, CheckKind>()
      let lastPass: CheckKind | undefined
      let lastRecovery: CheckKind | undefined
      const recoveryKinds = new Set<CheckKind>()
      for (const check of turn.checks) {
        const key = digest([...scope, check.kind, check.command])
        if (!check.passed) {
          failures.delete(key)
          failures.add(key)
          failuresThisTurn.delete(key)
          failuresThisTurn.set(key, check.kind)
          continue
        }
        const recovered = failures.delete(key)
        rewards.set(check.kind, Math.max(rewards.get(check.kind) ?? 0, recovered ? 3 : 2))
        failuresThisTurn.delete(key)
        lastPass = check.kind
        if (recovered) {
          lastRecovery = check.kind
          recoveryKinds.add(check.kind)
        }
      }
      const lastFailure = [...failuresThisTurn.values()].at(-1)
      const lastCheck: State['lastCheck'] = lastFailure ? { kind: 'fail', check: lastFailure, at }
        : lastRecovery ? { kind: 'recovery', check: lastRecovery, at }
        : lastPass ? { kind: 'pass', check: lastPass, at }
        : undefined
      const traits = state.traits ?? EMPTY_TRAITS
      return { ...state, xp: state.xp + 1 + [...rewards.values()].reduce((sum, xp) => sum + xp, 0),
        traits: { ...traits, company: traits.company + 1, craft: traits.craft + rewards.size, grit: traits.grit + recoveryKinds.size },
        lastCheck: lastCheck ?? state.lastCheck, lastReaction: lastCheck ?? { kind: 'turn', at }, receipts: [...state.receipts, receipt].slice(-1024), failedChecks: [...failures].slice(-256) }
    }, signal),
  }
}

export function petStore() {
  return createPetStore(path.join(process.env.AGENT_VIEWER_TAMAGOTCHI_DIR || path.join(homedir(), '.agent-viewer', 'tamagotchi'), 'pet.json'))
}
