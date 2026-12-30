// The list panels in the TUI. An index build runs in its own process, so reading
// hundreds of transcripts never holds the render thread.
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { pluginService } from '../pluginServices'
import type { PanelService } from '../../../lib/panels/types'

const startBuild = () => {
  spawn(process.execPath, ['run', fileURLToPath(new URL('../../../bin/brumby-tools.ts', import.meta.url)), 'semantic', 'build'], {
    stdio: 'ignore',
    detached: true,
  }).unref()
}

export const tuiPanels: PanelService = {
  read: (request) => pluginService('panels').read(request),
  async act(request) {
    const { result, build } = await pluginService('panels').act(request)
    if (build) startBuild()
    return result
  },
}
