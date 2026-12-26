import { fetchGitData } from '../../../lib/gitProvider'
import { runGitCommand } from '../../../lib/gitNodeProvider'
import { readTuiSessionBookmarkIds } from '../../../lib/tui/service'
import type { PluginHandoffService } from '../../../lib/plugins/handoff'

/** In-process reads; git and the bookmark store are both local to the TUI. */
export const tuiHandoff: PluginHandoffService = {
  async switchProvider(request, signal) {
    const { isRemoteAttached, remoteJson } = await import('../../../lib/tui/remote')
    if (isRemoteAttached()) return remoteJson<import('../../../lib/plugins/handoff').SwitchResult>('/api/conversations',
      { method: 'POST', body: JSON.stringify(request), signal })
    return (await import('../../../lib/conversations/service')).switchProvider(request, signal)
  },
  async readGit(cwd, signal) {
    signal?.throwIfAborted()
    const data = await fetchGitData(cwd, runGitCommand)
    signal?.throwIfAborted()
    return data
  },
  async bookmarkIds(session, signal) {
    signal?.throwIfAborted()
    return readTuiSessionBookmarkIds(session)
  },
}
