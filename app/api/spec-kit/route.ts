import { NextRequest, NextResponse } from 'next/server'
import { pluginService } from '@/lib/plugins/services/web'
import { STALE_ARTIFACT } from '@/lib/specKit/edit'
import type { SpecKitAction } from '@/lib/specKit/types'

const failure = (error: unknown, status = 400) => {
  const message = error instanceof Error ? error.message : 'Spec Kit failed'
  return NextResponse.json({ error: message }, { status: message === STALE_ARTIFACT ? 409 : status })
}

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams
  const cwd = query.get('cwd')
  if (!cwd) return NextResponse.json({ error: 'cwd is required' }, { status: 400 })
  try {
    const path = query.get('path'),
      team = query.get('team')
    if (path) return NextResponse.json(await pluginService('specKit').readSpecArtifact(cwd, path))
    if (team) return NextResponse.json(await pluginService('specKit').specTeamPlan(cwd, team))
    return NextResponse.json(await pluginService('specKit').readSpecKit(cwd, query.get('session') ?? undefined))
  } catch (error) {
    return failure(error, 500)
  }
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { cwd?: unknown; action?: SpecKitAction } | null
  if (!body || typeof body.cwd !== 'string' || !body.cwd || typeof body.action?.action !== 'string')
    return NextResponse.json({ error: 'cwd and action are required' }, { status: 400 })
  try {
    return NextResponse.json(await pluginService('specKit').actSpecKit(body.cwd, body.action))
  } catch (error) {
    return failure(error)
  }
}
