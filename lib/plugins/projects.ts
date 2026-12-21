// The Projects service both renderers' views speak. Browser-safe.
import type { ProjectConversation, ProjectDetail, ProjectOperation, ProjectResult, ProjectsSnapshot, RecentSession } from '../projects/model'

export interface PluginProjectsService {
  read(signal?: AbortSignal): Promise<ProjectsSnapshot>
  detail(project: string, signal?: AbortSignal): Promise<ProjectDetail>
  /** The coordinator's conversation, or a thread's. */
  conversation(project: string, thread: string | null, signal?: AbortSignal): Promise<ProjectConversation>
  recent(project: string): Promise<RecentSession[]>
  apply(operation: ProjectOperation): Promise<ProjectResult>
}
