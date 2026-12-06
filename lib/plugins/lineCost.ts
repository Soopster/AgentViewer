// Cost of code as a plugin service: what the code in a repository cost to
// produce, and how much of that spend is still in it. Browser-safe types only.
import type { FileCost, LineCostReport } from '../lineCost/model'

export type PluginLineCostService = {
  /** The repository holding `cwd` (the host's own directory when null). */
  readonly report: (cwd: string | null, signal?: AbortSignal) => Promise<LineCostReport>
  /** One file's line of that report, or null when no indexed edit touched it. */
  readonly file: (file: string, cwd: string | null, signal?: AbortSignal) => Promise<FileCost | null>
}
