// The Correction Memory store: one personal file every repository shares, written by the TUI, the daemon and the
// schedules engine alike — so every write is a read-modify-write under a file lock, atomic and 0600.
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { withFileLock } from '../fileLock'
import type { CorrectionCandidate, CorrectionRule } from './types'

export type CorrectionsState = {
  version: 1
  sequence: number
  rules: CorrectionRule[]
  /** Candidates found and not yet examined by a model, newest last. */
  pending: CorrectionCandidate[]
  /** Candidate ids already examined (or set aside), so nothing is mined twice. */
  examined: string[]
  /** The last session-index row scanned. Rows, not timestamps: a session indexed late carries old timestamps. */
  indexCursor: number
  lastMinedAt?: number
  lastMineError?: string
  /** Session key → rule ids it has been shown, in insertion order (oldest sessions dropped first). */
  injected: Record<string, string[]>
}

export const PENDING_LIMIT = 500
export const EXAMINED_LIMIT = 20_000
export const INJECTED_SESSIONS_LIMIT = 2000
export const RULE_LIMIT = 400
export const EVIDENCE_LIMIT = 12

export const emptyCorrectionsState = (): CorrectionsState => ({ version: 1, sequence: 0, rules: [], pending: [], examined: [], indexCursor: 0, injected: {} })

export const defaultCorrectionsDirectory = (): string => process.env.AGENT_VIEWER_CORRECTIONS_DIR || path.join(homedir(), '.agent-viewer', 'corrections')

export function correctionsStore(directory: () => string = defaultCorrectionsDirectory) {
  const file = () => path.join(directory(), 'store.json')
  const read = async (): Promise<CorrectionsState> => {
    try {
      const parsed = JSON.parse(await readFile(file(), 'utf8')) as Partial<CorrectionsState>
      return { ...emptyCorrectionsState(), ...parsed, version: 1 }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyCorrectionsState()
      // A store that does not parse is never written over: that would discard every learned rule.
      throw new Error(`Correction Memory store at ${file()} could not be read: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const bound = (state: CorrectionsState) => {
    if (state.pending.length > PENDING_LIMIT) state.pending = state.pending.slice(-PENDING_LIMIT)
    if (state.examined.length > EXAMINED_LIMIT) state.examined = state.examined.slice(-EXAMINED_LIMIT)
    const keys = Object.keys(state.injected)
    if (keys.length > INJECTED_SESSIONS_LIMIT) for (const key of keys.slice(0, keys.length - INJECTED_SESSIONS_LIMIT)) delete state.injected[key]
    for (const rule of state.rules) if (rule.evidence.length > EVIDENCE_LIMIT) rule.evidence = rule.evidence.slice(-EVIDENCE_LIMIT)
  }
  return {
    file,
    read,
    /** Runs `change` on the current state and writes the result, unless it returns false. */
    async update<T>(change: (state: CorrectionsState) => T | false): Promise<{ state: CorrectionsState; result: T | false }> {
      await mkdir(directory(), { recursive: true, mode: 0o700 })
      return withFileLock(file(), async () => {
        const state = await read()
        const result = change(state)
        if (result === false) return { state, result }
        state.sequence++
        bound(state)
        const temp = `${file()}.${process.pid}.${Date.now()}.tmp`
        await writeFile(temp, JSON.stringify(state), { mode: 0o600 })
        await chmod(temp, 0o600)
        await rename(temp, file())
        return { state, result }
      })
    },
  }
}
export type CorrectionsStore = ReturnType<typeof correctionsStore>
