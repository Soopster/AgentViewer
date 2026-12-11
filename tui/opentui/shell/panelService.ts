// The list panels in the TUI. An index build runs in its own process, so reading
// hundreds of transcripts never holds the render thread.
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import type { PanelService } from '../../../lib/panels/types'

const startBuild = () => {
  spawn(process.execPath, ['run', fileURLToPath(new URL('../../../bin/agent-viewer-tools.ts', import.meta.url)), 'semantic', 'build'], { stdio: 'ignore', detached: true }).unref()
}

async function panels(): Promise<PanelService> {
  const [{ panelService }, { setBuildStarter }] = await Promise.all([import('../../../lib/panels'), import('../../../lib/panels/semanticSearch')])
  setBuildStarter(startBuild)
  return panelService
}

export const tuiPanels: PanelService = {
  read: async (request) => (await panels()).read(request),
  act: async (request) => (await panels()).act(request),
}
