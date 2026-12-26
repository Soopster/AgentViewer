import type { RunPlaybook } from '../agentProtocol'
import type { CeAction, CeArtifact, CeState } from '../compound/types'

/** A repository's Compound Engineering documents. Writes are confined to its artifact root and root documents. */
export type PluginCompoundService = {
  readonly read: (cwd: string, session?: string, signal?: AbortSignal) => Promise<CeState>
  readonly artifact: (cwd: string, path: string, signal?: AbortSignal) => Promise<CeArtifact>
  /** 'save' answers the new CeArtifact. */
  readonly act: (cwd: string, action: CeAction) => Promise<unknown>
  readonly teamPlan: (cwd: string, plan: string) => Promise<RunPlaybook>
}
