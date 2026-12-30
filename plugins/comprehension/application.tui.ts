import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginApplicationModule } from '../../lib/plugins/application'
import { setCodeSeenSink } from '../../lib/comprehension/sink'

// TUI: while the plugin is on, what viewers report as read is recorded
// batched per file so a scroll through many views is one write each.
export const tuiApplication: PluginApplicationModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'comprehension',
  activate(context) {
    const pending = new Map<string, string[]>()
    let timer: ReturnType<typeof setTimeout> | null = null
    const flush = () => {
      timer = null
      const batch = [...pending]
      pending.clear()
      void import('../../tui/opentui/shell/sdk').then(async ({ pluginService }) => {
        for (const [key, lines] of batch) {
          const [repoCwd, file] = key.split('\0') as [string, string]
          await pluginService('comprehension')
            .noteCodeSeen(file, lines, repoCwd || undefined)
            .catch(() => 0)
        }
      })
    }
    context.defer(
      setCodeSeenSink((file, lines, repoCwd) => {
        const key = `${repoCwd ?? ''}\0${file}`
        pending.set(key, [...(pending.get(key) ?? []), ...lines])
        timer ??= setTimeout(flush, 500)
      }),
    )
    context.defer(() => {
      if (timer) {
        clearTimeout(timer)
        flush()
      }
    })
    return { onSessionActivity: () => {} }
  },
}
