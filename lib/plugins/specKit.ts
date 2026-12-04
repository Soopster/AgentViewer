import type { RunPlaybook } from '../agentProtocol'
import type { SpecArtifact, SpecKitAction, SpecKitState } from '../specKit/types'

/** A repository's Spec Kit features and artifacts. Writes are confined to specs/ and .specify/. */
export type PluginSpecKitService = {
  readonly read: (cwd: string, session?: string, signal?: AbortSignal) => Promise<SpecKitState>
  readonly artifact: (cwd: string, path: string, signal?: AbortSignal) => Promise<SpecArtifact>
  /** 'save', 'toggle' and 'clarify' answer the new SpecArtifact. */
  readonly act: (cwd: string, action: SpecKitAction) => Promise<unknown>
  readonly teamPlan: (cwd: string, feature: string) => Promise<RunPlaybook>
}
