import { NextResponse } from 'next/server'
import { addComment, readComments } from '@/lib/multiplayer/store'
import { requestDevice } from '@/lib/multiplayer/requestDevice'

// Comments people leave on a session. GET ?sessionKey=; POST { sessionKey,
// messageUuid?, author, clientId, text }.
export async function GET(request: Request) {
  const sessionKey = new URL(request.url).searchParams.get('sessionKey')
  if (!sessionKey) return NextResponse.json({ error: 'sessionKey is required' }, { status: 400 })
  return NextResponse.json({ comments: await readComments(sessionKey) })
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  try {
    const comment = await addComment({
      sessionKey: typeof body?.sessionKey === 'string' ? body.sessionKey : '',
      messageUuid: typeof body?.messageUuid === 'string' ? body.messageUuid : null,
      author: typeof body?.author === 'string' && body.author.trim() ? body.author.trim().slice(0, 60) : 'Someone',
      clientId: typeof body?.clientId === 'string' ? body.clientId.slice(0, 80) : '',
      device: await requestDevice(request),
      text: typeof body?.text === 'string' ? body.text : '',
    })
    return NextResponse.json({ comment })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not comment' }, { status: 400 })
  }
}
