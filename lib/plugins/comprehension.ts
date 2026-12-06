// Comprehension debt as a plugin service: how much of the agents' code a
// person has looked at, and marking a file read. Browser-safe types only.
import type { ComprehensionReport } from '../comprehension/model'

export type PluginComprehensionService = {
  /** The repository holding `cwd` (the host's own directory when null). */
  readonly report: (cwd: string | null, signal?: AbortSignal) => Promise<ComprehensionReport>
  /** Every line of an absolute `file` now counts as read. */
  readonly markRead: (file: string) => Promise<void>
}
