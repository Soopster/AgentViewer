// The Beads service contract both renderers' views speak. Browser-safe.

import type { BeadBoard } from '../beads/model'
import type { BeadOperation, BeadResult } from '../beads/operations'
import type { Formula } from '../beads/formulas'

export type BeadsSnapshot = {
  repoRoot: string
  /** False until the repository's first issue is created. */
  exists: boolean
  board: BeadBoard
  formulas: Formula[]
  problems: string[]
}
export type BeadsSessionRef = { sessionId: string; provider: string }
export type BeadsMutation = BeadsSnapshot & { result: BeadResult }

export interface PluginBeadsService {
  read(cwd: string, signal?: AbortSignal): Promise<BeadsSnapshot>
  apply(cwd: string, operation: BeadOperation, signal?: AbortSignal): Promise<BeadsMutation>
  /** Starts a new chat on an issue: claims it, links the session and sends the work. */
  dispatch(cwd: string, id: string, provider: string): Promise<BeadsMutation & { session: BeadsSessionRef }>
  /** Hands an epic's unfinished steps to a Coordinator team led by `session`, or by a new chat. */
  coordinate(cwd: string, id: string, provider: string, session?: BeadsSessionRef | null): Promise<BeadsMutation & { session: BeadsSessionRef }>
  /** Saves a molecule's steps as a reusable formula in the user's Beads folder. */
  distill(cwd: string, id: string, name: string): Promise<BeadsMutation>
  /** Asks GitHub about `gh:pr` gates and closes the merged ones. */
  checkGates(cwd: string): Promise<BeadsMutation>
}
