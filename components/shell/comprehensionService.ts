import type { ComprehensionReport } from '../../lib/comprehension/model'
import type { PluginComprehensionService } from '../../lib/plugins/comprehension'

export const webComprehension: PluginComprehensionService = {
  async report(cwd, signal) {
    const response = await fetch(`/api/comprehension${cwd ? `?cwd=${encodeURIComponent(cwd)}` : ''}`, { signal })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || body.error) throw new Error(body.error || `Could not read comprehension (${response.status})`)
    return body as ComprehensionReport
  },
  async markRead(file) {
    const response = await fetch('/api/comprehension', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ file, all: true }),
    })
    if (!response.ok) throw new Error(`Could not mark ${file} read (${response.status})`)
  },
}
