import type { TurnCheckpoint } from './checkpoints'

export type Moment = {
  id: string
  kind: 'commit' | 'turn' | 'now'
  at: number
  label: string
  sha: string
  parent?: string
  branch?: string
  turn?: TurnCheckpoint
}
export type Timeline = {
  root: string
  worktrees: string[]
  branch: string
  moments: Moment[]
  more: boolean
  retained: number
}
export type Change = { path: string; added: number; removed: number; binary: boolean; status: string }
export type Range = { a: string; b: string }
export type Conversation = { prompt: string; uuid: string; response: string; files: string[]; inferred: boolean }
export type HistoryRequest = {
  timeline: { limit: number; worktree?: string }
  older: { head: string; skip: number }
  previewBranch: { id: string }
  changes: Range
  file: Range & { path: string; view: 'diff' | 'before' | 'after' }
  context: { ref: string }
  branch: { id: string }
}
export type HistoryResults = {
  timeline: Timeline
  older: { commits: Moment[]; more: boolean }
  previewBranch: { base: string; files: string[]; destination: string }
  changes: Change[]
  file: string
  context: Conversation | null
  branch: { path: string; branch: string }
}
export type TimeMachineService = <K extends keyof HistoryRequest>(
  cwd: string,
  action: K,
  input: HistoryRequest[K],
  signal?: AbortSignal,
) => Promise<HistoryResults[K]>
