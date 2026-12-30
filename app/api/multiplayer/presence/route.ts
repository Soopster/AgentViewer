import { NextResponse } from 'next/server'
import { heartbeat, readComments, readPresence } from '@/lib/multiplayer/store'
import { requestDevice } from '@/lib/multiplayer/requestDevice'

// Who has which session open. GET lists live presence; POST { clientId, name,
// kind, sessionKey, leaving? } is a client's heartbeat. The device is the
// request's paired device, never the client's own claim.
export async function GET() {
  return NextResponse.json({ presence: await readPresence() })
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const clientId = typeof body?.clientId === 'string' ? body.clientId.slice(0, 80) : ''
  if (!clientId) return NextResponse.json({ error: 'clientId is required' }, { status: 400 })
  const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 60) : 'Someone'
  const sessionKey = typeof body?.sessionKey === 'string' ? body.sessionKey.slice(0, 300) : null
  const presence = await heartbeat(
    { clientId, name, kind: body?.kind === 'tui' ? 'tui' : 'web', device: await requestDevice(request), sessionKey },
    body?.leaving === true,
  )
  const comments =
    body?.includeComments === true && body.leaving !== true && typeof body.sessionKey === 'string' ? await readComments(body.sessionKey) : undefined
  return NextResponse.json({ presence, comments })
}
