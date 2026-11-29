import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginApplicationModule } from '../../lib/plugins/application'
import { setCodeSeenSink } from '../../lib/comprehension/sink'

// Web: while the plugin is on, what viewers report as read is posted to the
// daemon, batched per file.
export const webApplication: PluginApplicationModule = {
  apiVersion: PLUGIN_API_VERSION, pluginId: 'comprehension',
  activate(context) {
    const pending = new Map<string, string[]>()
    let timer: ReturnType<typeof setTimeout> | null = null
    const flush = () => {
      timer = null
      for (const [file, lines] of pending) {
        void fetch('/api/comprehension', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ file, lines }), keepalive: true }).catch(() => {})
      }
      pending.clear()
    }
    context.defer(setCodeSeenSink((file, lines) => {
      pending.set(file, [...(pending.get(file) ?? []), ...lines])
      timer ??= setTimeout(flush, 500)
    }))
    context.defer(() => { if (timer) { clearTimeout(timer); flush() } })
    return { onSessionActivity: () => {} }
  },
}
