// Session Goals — local persistence.
//
// One flat JSON file under .agent-viewer-data/, keyed by provider + instance +
// session so the same native session id can hold independent goals under two
// configured accounts. Nothing here is provider-specific: a goal is a note the
// viewer keeps for itself and acts on through sessionBackend.

import path from 'node:path'
import { readJson, updateJson } from './panels/jsonFile'
import {
  DEFAULT_MAX_CONTINUATIONS,
  parseSessionGoalKey,
  sanitizeSessionGoal,
  sessionGoalKey,
  type SessionGoal,
} from './sessionGoals'
import type { AgentProvider } from './types'

const DATA_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), '.agent-viewer-data')
const GOALS_FILE = path.join(DATA_DIR, 'session-goals.json')

export type SessionGoalTarget = {
  provider: AgentProvider
  providerInstanceId?: string
  sessionId: string
}

type GoalStore = Record<string, SessionGoal>

function sanitizeStore(parsed: unknown): GoalStore {
  const store: GoalStore = {}
  if (!parsed || typeof parsed !== 'object') return store
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    const parsedKey = parseSessionGoalKey(key)
    const goal = sanitizeSessionGoal(value, parsedKey?.provider, parsedKey?.sessionId)
    if (goal) store[key] = goal
  }
  return store
}

// Read from disk each time: the web server and a TUI both write this file, and a copy kept in
// memory would bring back a goal the other removed.
async function loadStore(): Promise<GoalStore> {
  try {
    return sanitizeStore(await readJson<unknown>(GOALS_FILE, {}))
  } catch (err) {
    // Writes throw instead, so an unreadable file is never replaced.
    console.error('[session-goals] Failed to read:', err)
    return {}
  }
}

async function updateStore(change: (store: GoalStore) => void): Promise<void> {
  await updateJson<unknown>(GOALS_FILE, {}, (parsed) => {
    const store = sanitizeStore(parsed)
    change(store)
    return store
  })
}

export async function readSessionGoal(target: SessionGoalTarget): Promise<SessionGoal | null> {
  const store = await loadStore()
  return store[sessionGoalKey(target.provider, target.providerInstanceId, target.sessionId)] ?? null
}

export async function listSessionGoals(): Promise<SessionGoal[]> {
  const store = await loadStore()
  return Object.values(store)
}

export async function upsertSessionGoal(goal: SessionGoal): Promise<SessionGoal> {
  await updateStore((store) => { store[sessionGoalKey(goal.provider, goal.providerInstanceId, goal.sessionId)] = goal })
  return goal
}

export async function createSessionGoal(input: {
  target: SessionGoalTarget
  objective: string
  tokenBudget?: number | null
  maxContinuations?: number
}): Promise<SessionGoal> {
  const now = new Date().toISOString()
  const goal: SessionGoal = {
    provider: input.target.provider,
    ...(input.target.providerInstanceId ? { providerInstanceId: input.target.providerInstanceId } : {}),
    sessionId: input.target.sessionId,
    objective: input.objective,
    status: 'active',
    tokenBudget: input.tokenBudget ?? null,
    tokensUsed: 0,
    continuations: 0,
    maxContinuations: input.maxContinuations ?? DEFAULT_MAX_CONTINUATIONS,
    createdAt: now,
    updatedAt: now,
    lastNote: null,
    lastDecision: null,
    lastEvaluatedAt: null,
    error: null,
  }
  return upsertSessionGoal(goal)
}

export type SessionGoalPatch = Partial<Pick<
  SessionGoal,
  'objective' | 'status' | 'tokenBudget' | 'tokensUsed' | 'continuations' | 'maxContinuations' |
  'lastNote' | 'lastDecision' | 'lastEvaluatedAt' | 'error'
>>

export async function patchSessionGoal(target: SessionGoalTarget, patch: SessionGoalPatch): Promise<SessionGoal | null> {
  const key = sessionGoalKey(target.provider, target.providerInstanceId, target.sessionId)
  if (!(key in await loadStore())) return null
  let next: SessionGoal | null = null
  await updateStore((store) => {
    const existing = store[key]
    if (!existing) return
    next = sanitizeSessionGoal({ ...existing, ...patch, updatedAt: new Date().toISOString() })
    if (next) store[key] = next
  })
  return next
}

export async function removeSessionGoal(target: SessionGoalTarget): Promise<boolean> {
  const key = sessionGoalKey(target.provider, target.providerInstanceId, target.sessionId)
  if (!(key in await loadStore())) return false
  await updateStore((store) => { delete store[key] })
  return true
}

/** Every goal for one native session id, across accounts. */
export async function listSessionGoalsForSessionId(sessionId: string): Promise<SessionGoal[]> {
  const goals = await listSessionGoals()
  return goals.filter((goal) => goal.sessionId === sessionId)
}
