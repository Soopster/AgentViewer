import { NextResponse } from 'next/server'
import { pluginService } from '@/lib/plugins/services/web'

// Cost of code: GET /api/line-cost?cwd=<dir> for the repository holding <dir>,
// or ?file=<path>&cwd=<dir> for one file of it.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const cwd = searchParams.get('cwd')?.trim() || null
  const file = searchParams.get('file')?.trim() || null
  try {
    if (file) return NextResponse.json({ file: await pluginService('lineCost').readFileLineCost(file, cwd) })
    return NextResponse.json(await pluginService('lineCost').readLineCostReport(cwd ?? process.cwd()))
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 })
  }
}
