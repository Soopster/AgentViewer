import { NextRequest, NextResponse } from 'next/server'
import { pluginService } from '@/lib/plugins/services/web'
import { reviewRequestSchema } from '@/lib/review/schema'

export async function GET(request: NextRequest) {
  try {
    const cwd = request.nextUrl.searchParams.get('cwd')
    if (!cwd) return NextResponse.json({ error: 'cwd is required' }, { status: 400 })
    const source = request.nextUrl.searchParams.get('source')
    const after = request.nextUrl.searchParams.get('after')
    const result = source
      ? await pluginService('review').read(cwd, source, after ? Number(after) : undefined)
      : { reviews: await pluginService('review').list(cwd) }
    return result === null ? new NextResponse(null, { status: 204 }) : NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 400 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = reviewRequestSchema.parse(await request.json())
    const result = await pluginService('review').mutate(body)
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 409 })
  }
}
