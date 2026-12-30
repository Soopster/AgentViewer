import { NextResponse } from 'next/server'
import { readSessionMarks } from '@/lib/beads/marks'
import { applyBeads, beadsCommand, checkGates, coordinateEpic, distillBead, dispatchBead, readBeads } from '@/lib/beads/service'
import { applyPluginSettings, isPluginEnabled } from '@/lib/plugins/enablement'
import { readPluginSettingsFile } from '@/lib/plugins/settingsFile'
export const runtime = 'nodejs'
function check(cwd: unknown): asserts cwd is string {
  applyPluginSettings(readPluginSettingsFile())
  if (!isPluginEnabled('beads')) throw new Error('Beads is disabled')
  if (typeof cwd !== 'string' || !cwd || cwd.length > 4096) throw new Error('Repository cwd is required')
}
const failure = (error: unknown) => NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 })
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams
    if (params.has('marks')) {
      applyPluginSettings(readPluginSettingsFile())
      return NextResponse.json({ result: isPluginEnabled('beads') ? await readSessionMarks() : [] }, { headers: { 'Cache-Control': 'no-store' } })
    }
    const cwd = params.get('cwd')
    check(cwd)
    return NextResponse.json({ result: await readBeads(cwd) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return failure(error)
  }
}
export async function POST(request: Request) {
  try {
    const body = await request.json()
    check(body.cwd)
    const provider = typeof body.provider === 'string' ? body.provider : 'claude'
    const result =
      body.action === 'dispatch'
        ? await dispatchBead(body.cwd, String(body.id), provider, beadsCommand())
        : body.action === 'coordinate'
          ? await coordinateEpic(body.cwd, String(body.id), provider, body.session ?? null)
          : body.action === 'distill'
            ? await distillBead(body.cwd, String(body.id), String(body.name))
            : body.action === 'gates'
              ? await checkGates(body.cwd)
              : body.action === 'apply'
                ? await applyBeads(body.cwd, body.operation, 'you')
                : null
    if (!result) throw new Error('Unknown action')
    return NextResponse.json({ result })
  } catch (error) {
    return failure(error)
  }
}
