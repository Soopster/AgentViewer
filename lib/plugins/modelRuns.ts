import type { AgentProvider } from '../types'

export type ModelChoice = { account: string; model: string }
export type Candidate = ModelChoice & {
  provider: AgentProvider
  status: 'starting' | 'running' | 'complete' | 'failed' | 'interrupted'
  sessionId?: string
  branch?: string
  path?: string
  error?: string
  finished?: number
  files?: number
  cost?: number | null
  answer?: string
}
export type ModelRun = {
  id: string
  started: number
  pid: number
  root: string
  branch: string
  base: string
  prompt: string
  candidates: Candidate[]
  settled?: boolean
  staged?: number
}
export type RunBoard = {
  accounts: { id: string; label: string }[]
  runs: ModelRun[]
}
export type Review = { revision: string; diff: string; files: number }
export type ModelAction =
  | { action: 'list' }
  | { action: 'models'; account: string }
  | { action: 'start'; prompt: string; choices: ModelChoice[] }
  | { action: 'review'; id: string; index: number }
  | { action: 'stage'; id: string; index: number; revision: string }
export type ModelResult = { board?: RunBoard; run?: ModelRun; review?: Review; models?: string[] }
export type ModelRunsService = (cwd: string, request: ModelAction, signal?: AbortSignal) => Promise<ModelResult>
