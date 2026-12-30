import { createHash, randomInt, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { withFileLock } from '../fileLock'
import type { PluginTurnTarget } from '../plugins/behavior'
import { CARE_COOLDOWN, CHECK_KINDS, CHECK_REACTIONS, INTERACTION_COOLDOWN, PAT_WINDOW, type CareAction, type CheckKind, type PetSnapshot } from './model'
import { EMPTY_TRAITS } from './traits'

const REACTIONS = ['hatch', 'feed', 'play', 'turn', 'interaction', 'pass', 'fail', 'recovery'] as const
type State = {
  version: 1
  hatchedAt: number
  xp: number
  lastReaction: { kind: (typeof REACTIONS)[number]; at: number; check?: CheckKind }
  nextFeedAt: number
  nextPlayAt: number
  profileSeed?: number
  muted?: boolean
  lastPatAt?: number
  traits?: Record<keyof typeof EMPTY_TRAITS, number>
  lastCheck?: { kind: (typeof CHECK_REACTIONS)[number]; at: number; check: CheckKind }
  lastInteractionAt: number
  receipts: string[]
  failedChecks: string[]
}

// Checked by hand: the pet is read at every launch, and a schema would load all of zod for it.
type Fields = Record<string, unknown>
function valid<T>(value: unknown, field: string, ok: boolean): T {
  if (!ok) throw new Error(`Invalid pet state: ${field}`)
  return value as T
}
const fields = (value: unknown, field: string) => valid<Fields>(value, field, typeof value === 'object' && value !== null && !Array.isArray(value))
const count = (from: Fields, key: string, max = Number.MAX_SAFE_INTEGER) =>
  valid<number>(from[key], key, Number.isSafeInteger(from[key]) && (from[key] as number) >= 0 && (from[key] as number) <= max)
const oneOf = <T extends string>(from: Fields, key: string, allowed: readonly T[]) => valid<T>(from[key], key, allowed.includes(from[key] as T))
const digests = (from: Fields, key: string, max: number) => {
  const list = from[key]
  return valid<string[]>(list, key, Array.isArray(list) && list.length <= max && list.every((item) => typeof item === 'string' && /^[a-f0-9]{64}$/.test(item)))
}

function parseState(raw: unknown): State {
  const from = fields(raw, 'state')
  const has = (key: string) => from[key] !== undefined
  const reaction = fields(from.lastReaction, 'lastReaction')
  const check = has('lastCheck') ? fields(from.lastCheck, 'lastCheck') : null
  const traits = has('traits') ? fields(from.traits, 'traits') : null
  return {
    version: valid<1>(from.version, 'version', from.version === 1),
    hatchedAt: count(from, 'hatchedAt'),
    xp: count(from, 'xp'),
    lastReaction: {
      kind: oneOf(reaction, 'kind', REACTIONS),
      at: count(reaction, 'at'),
      ...(reaction.check === undefined ? {} : { check: oneOf(reaction, 'check', CHECK_KINDS) }),
    },
    nextFeedAt: count(from, 'nextFeedAt'),
    nextPlayAt: count(from, 'nextPlayAt'),
    ...(has('profileSeed') ? { profileSeed: count(from, 'profileSeed', 0xffffff) } : {}),
    ...(has('muted') ? { muted: valid<boolean>(from.muted, 'muted', typeof from.muted === 'boolean') } : {}),
    ...(has('lastPatAt') ? { lastPatAt: count(from, 'lastPatAt') } : {}),
    ...(traits
      ? {
          traits: {
            company: count(traits, 'company'),
            curiosity: count(traits, 'curiosity'),
            craft: count(traits, 'craft'),
            grit: count(traits, 'grit'),
            bond: count(traits, 'bond'),
          },
        }
      : {}),
    ...(check ? { lastCheck: { kind: oneOf(check, 'kind', CHECK_REACTIONS), at: count(check, 'at'), check: oneOf(check, 'check', CHECK_KINDS) } } : {}),
    lastInteractionAt: count(from, 'lastInteractionAt'),
    receipts: digests(from, 'receipts', 1024),
    failedChecks: digests(from, 'failedChecks', 256),
  }
}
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
    try {
      return parseState(JSON.parse(await readFile(file, 'utf8')))
    } catch (error) {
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
        } finally {
          await rm(temporary, { force: true })
        }
      }
      return snapshot(after)
    })
  }
  return {
    read: async () => snapshot(await read()),
    act: (action: CareAction, signal?: AbortSignal) =>
      update((state, at) => {
        if (action === 'hatch')
          return (
            state ?? {
              version: 1,
              hatchedAt: at,
              xp: 0,
              lastReaction: { kind: 'hatch', at },
              profileSeed: randomInt(0x1000000),
              nextFeedAt: 0,
              nextPlayAt: 0,
              lastInteractionAt: 0,
              receipts: [],
              failedChecks: [],
            }
          )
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
        return { ...state, xp: state.xp + 2, lastReaction: { kind: action, at }, [cooldown]: at + CARE_COOLDOWN, traits: { ...traits, bond: traits.bond + 1 } }
      }, signal),
    interaction: (observedAt: number, signal: AbortSignal) =>
      update((state, at) => {
        if (!state || observedAt < state.hatchedAt || (state.lastInteractionAt > 0 && observedAt < state.lastInteractionAt + INTERACTION_COOLDOWN)) return state
        const traits = state.traits ?? EMPTY_TRAITS
        return {
          ...state,
          xp: state.xp + 1,
          lastReaction: { kind: 'interaction', at },
          lastInteractionAt: observedAt,
          traits: { ...traits, curiosity: traits.curiosity + 1 },
        }
      }, signal),
    turn: (target: PluginTurnTarget, turn: ObservedTurn, signal: AbortSignal) =>
      update((state, at) => {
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
        const lastCheck: State['lastCheck'] = lastFailure
          ? { kind: 'fail', check: lastFailure, at }
          : lastRecovery
            ? { kind: 'recovery', check: lastRecovery, at }
            : lastPass
              ? { kind: 'pass', check: lastPass, at }
              : undefined
        const traits = state.traits ?? EMPTY_TRAITS
        return {
          ...state,
          xp: state.xp + 1 + [...rewards.values()].reduce((sum, xp) => sum + xp, 0),
          traits: { ...traits, company: traits.company + 1, craft: traits.craft + rewards.size, grit: traits.grit + recoveryKinds.size },
          lastCheck: lastCheck ?? state.lastCheck,
          lastReaction: lastCheck ?? { kind: 'turn', at },
          receipts: [...state.receipts, receipt].slice(-1024),
          failedChecks: [...failures].slice(-256),
        }
      }, signal),
  }
}

export function petStore() {
  return createPetStore(path.join(process.env.BRUMBY_TAMAGOTCHI_DIR || path.join(homedir(), '.brumby', 'tamagotchi'), 'pet.json'))
}
