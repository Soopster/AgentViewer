import path from 'node:path'
import { NextResponse } from 'next/server'
import { nativeAdvisorPanel } from '@/lib/advisor/panel'
import type { AdvisorSessionRef } from '@/lib/plugins/advisor'
export const runtime = 'nodejs'

// The Advisor panel's reads and actions. Settings are the person's alone: this route is how the panel writes them,
// so it is write-scoped, and a paired read-only device can see the settings but never change them or spend usage.
const fail = (error: unknown) => NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 })
const sessionOf = (provider: unknown, sessionId: unknown): AdvisorSessionRef | null =>
  typeof sessionId === 'string' && sessionId && sessionId.length <= 200
    ? { ...(typeof provider === 'string' && provider && provider.length <= 40 ? { provider: provider as AdvisorSessionRef['provider'] } : {}), sessionId }
    : null

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  try {
    return NextResponse.json(
      { result: await nativeAdvisorPanel.read(sessionOf(params.get('provider'), params.get('sessionId')), request.signal) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    if (!body || typeof body !== 'object') throw new Error('A JSON body is required')
    let result: unknown
    if (body.action === 'configure' && body.change && typeof body.change === 'object' && !Array.isArray(body.change))
      result = await nativeAdvisorPanel.configure(body.change)
    else if (body.action === 'resolve' && typeof body.id === 'string' && body.id.length <= 64 && typeof body.accept === 'boolean')
      result = await nativeAdvisorPanel.resolve(body.id, body.accept)
    else if (body.action === 'ask' && typeof body.cwd === 'string' && path.isAbsolute(body.cwd) && body.cwd.length <= 4096) {
      result = await nativeAdvisorPanel.ask(
        {
          cwd: body.cwd,
          session: sessionOf(body.provider, body.sessionId),
          ...(typeof body.question === 'string' ? { question: body.question.slice(0, 4000) } : {}),
        },
        request.signal,
      )
    } else throw new Error('Unknown Advisor operation')
    return NextResponse.json({ result })
  } catch (error) {
    return fail(error)
  }
}
