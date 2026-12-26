import type { PluginRunLaunchService } from './runLaunch'

export type PluginWorkspaceNavigation = {
  openGit: (cwd: string) => void
  openRun: (runId: string) => void
  openWorkflow: (cwd: string, launch: PluginRunLaunchService) => void
}
