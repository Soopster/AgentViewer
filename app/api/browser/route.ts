import { randomUUID } from 'node:crypto'
import { openPreview } from '@/lib/browser/preview'
import { applyPluginSettings, isPluginEnabled } from '@/lib/plugins/enablement'
import { readPluginSettingsFile } from '@/lib/plugins/settingsFile'

export const runtime = 'nodejs'
const previews = new Map<string, Awaited<ReturnType<typeof openPreview>>>()
let starting = 0

export async function POST(request: Request) {
  try {
    if (!request.headers.get('content-type')?.startsWith('application/json')) throw new Error('Expected JSON')
    const body = await request.text()
    if (body.length > 24000) throw new Error('Request too large')
    const action = JSON.parse(body)
    const preview = previews.get(action.id)
    if (action.op === 'close') {
      preview?.close()
      return Response.json({})
    }
    if (action.op === 'open') {
      applyPluginSettings(readPluginSettingsFile())
      if (!isPluginEnabled('browser')) throw new Error('Browser is disabled')
      if (starting + previews.size >= 6) throw new Error('Close another interactive preview first')
      const id = randomUUID()
      starting++
      try {
        const tab = await openPreview(action.url, () => previews.delete(id))
        previews.set(id, tab)
        if (request.signal.aborted) tab.close()
        return Response.json({ id })
      } finally {
        starting--
      }
    }
    if (!preview) throw new Error('Preview expired. Reopen interactive mode.')
    if (action.op === 'share') return Response.json({ prompt: preview.share() })
    if (action.op === 'take') {
      preview.take()
      return Response.json({})
    }
    return Response.json(await preview.run(action))
  } catch (e) {
    return Response.json({ error: String(e).slice(0, 500) }, { status: 400 })
  }
}
