import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { addBridgeMessage, loadBridgeMessagesForSession } from '@/lib/bridgeMessages'
import type { AgentProvider } from '@/lib/types'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const provider = (searchParams.get('provider') || undefined) as AgentProvider | undefined
  const sessionId = searchParams.get('sessionId')
  const providerInstanceId = searchParams.get('providerInstanceId') || undefined

  if (!sessionId) {
    return NextResponse.json({ error: 'Missing sessionId' }, { status: 400 })
  }
  if (provider && provider !== 'claude') {
    return NextResponse.json({ error: 'The channel bridge is only available for Claude sessions' }, { status: 400 })
  }

  try {
    return NextResponse.json({ messages: await loadBridgeMessagesForSession(provider, sessionId, providerInstanceId) })
  } catch (error) {
    console.error('[bridge-messages-api] Failed to read:', error)
    return NextResponse.json({ error: 'Failed to read bridge messages' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as Record<string, unknown>
  const provider = body.provider as AgentProvider | undefined
  const sessionId = body.sessionId as string | undefined
  const providerInstanceId = typeof body.providerInstanceId === 'string' ? body.providerInstanceId : undefined
  const kind = body.kind as 'sent' | 'reply' | undefined
  const text = body.text as string | undefined
  const timestamp = body.timestamp as string | undefined

  if (!sessionId || !kind || !text) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }
  if (provider && provider !== 'claude') {
    return NextResponse.json({ error: 'The channel bridge is only available for Claude sessions' }, { status: 400 })
  }

  try {
    await addBridgeMessage(provider, sessionId, kind, text, timestamp, providerInstanceId)
  } catch (error) {
    console.error('[bridge-messages-api] Failed to save:', error)
    return NextResponse.json({ error: 'Failed to save bridge messages' }, { status: 500 })
  }

  return NextResponse.json({ success: true })
}
