import type { FileCost, LineCostReport } from '../../lib/lineCost/model'
import type { PluginLineCostService } from '../../lib/plugins/lineCost'

async function read<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal })
  const body = await response.json().catch(() => ({}))
  if (!response.ok || body.error) throw new Error(body.error || `Could not read the cost of code (${response.status})`)
  return body as T
}

export const webLineCost: PluginLineCostService = {
  report: (cwd, signal) => read<LineCostReport>(`/api/line-cost${cwd ? `?cwd=${encodeURIComponent(cwd)}` : ''}`, signal),
  file: async (file, cwd, signal) =>
    (await read<{ file: FileCost | null }>(`/api/line-cost?file=${encodeURIComponent(file)}${cwd ? `&cwd=${encodeURIComponent(cwd)}` : ''}`, signal)).file,
}
