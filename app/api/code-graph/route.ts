import { NextResponse } from 'next/server'
import { pluginService } from '@/lib/plugins/services/web'
import { applyPluginSettings, isPluginEnabled } from '@/lib/plugins/enablement'
import { readPluginSettingsFile } from '@/lib/plugins/settingsFile'

export const runtime = 'nodejs'

// Code Graph: GET ?cwd=<dir>&view=status|hotspots, ?view=search&query=, ?view=report&tool=&symbol=; POST {cwd, action:'sync', force?}.
function check(cwd: unknown): asserts cwd is string {
  applyPluginSettings(readPluginSettingsFile())
  if (!isPluginEnabled('code-graph')) throw new Error('Code Graph is disabled')
  if (typeof cwd !== 'string' || !cwd || cwd.length > 4096) throw new Error('A project directory is required')
}
const failure = (error: unknown) => NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 })
const REPORTS = ['node', 'callers', 'callees', 'impact'] as const

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams
    const cwd = params.get('cwd')
    check(cwd)
    const view = params.get('view') ?? 'status'
    if (view === 'status') return NextResponse.json({ result: await pluginService('codeGraph').status(cwd, request.signal) })
    if (view === 'overview') return NextResponse.json({ result: await pluginService('codeGraph').overview(cwd, request.signal) })
    if (view === 'hotspots')
      return NextResponse.json({ result: await pluginService('codeGraph').hotSpots(cwd, request.signal, { includeTests: params.get('tests') === '1' }) })
    if (view === 'search')
      return NextResponse.json({
        result: await pluginService('codeGraph').search(
          cwd,
          (params.get('query') ?? '').slice(0, 300),
          request.signal,
          (params.get('kind') ?? '').slice(0, 30) || undefined,
        ),
      })
    if (view === 'report') {
      const tool = REPORTS.find((name) => name === params.get('tool'))
      if (!tool) throw new Error('Unknown report')
      return NextResponse.json({ result: await pluginService('codeGraph').report(cwd, tool, (params.get('symbol') ?? '').slice(0, 300), request.signal) })
    }
    throw new Error('Unknown view')
  } catch (error) {
    return failure(error)
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    check(body.cwd)
    if (body.action !== 'sync') throw new Error('Unknown action')
    return NextResponse.json({ result: await pluginService('codeGraph').sync(body.cwd, body.force === true, request.signal) })
  } catch (error) {
    return failure(error)
  }
}
