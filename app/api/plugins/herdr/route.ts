import { readPluginSettingsFile } from '@/lib/plugins/settingsFile'
import { createHerdrService, herdrRequest } from '@/lib/herdr/server'

const headers = { 'Cache-Control': 'no-store' }

export async function POST(request: Request) {
  const hostname = new URL(request.url).hostname
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
    return Response.json({ error: 'Herdr is available through the local Brumby daemon.' }, { status: 403, headers })
  }
  const settings = readPluginSettingsFile()
  if (settings.disabled.includes('herdr')) {
    return Response.json({ error: 'Enable Herdr in Brumby’s Plugins settings.' }, { status: 403, headers })
  }
  const parsed = herdrRequest.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'Invalid Herdr request.' }, { status: 400, headers })
  const input = parsed.data
  if (input.action === 'launch' && settings.disabled.includes('coordination')) {
    return Response.json({ error: 'Enable the Coordination plugin to start a team.' }, { status: 403, headers })
  }
  try {
    const service = createHerdrService()
    let data: unknown
    switch (input.action) {
      case 'sessions':
        data = await service.sessions(request.signal)
        break
      case 'agents':
        data = await service.agents(input.endpoint, request.signal)
        break
      case 'repository':
        data = await service.repository(input.target, request.signal)
        break
      case 'detail':
        data = await service.detail(input.target, request.signal)
        break
      case 'preview':
        data = await service.preview(input.target, request.signal)
        break
      case 'focus':
        await service.focus(input.target)
        break
      case 'launch':
        data = await service.launch(input.launch)
        break
    }
    return Response.json({ data: data ?? null }, { headers })
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Herdr request failed.' }, { status: 409, headers })
  }
}
