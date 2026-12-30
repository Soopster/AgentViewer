import { NextResponse } from 'next/server'
import { z } from 'zod'
import { isPluginEnabled } from '@/lib/plugins/enablement'
import { pluginBehaviorHost } from '@/lib/plugins/serverBehaviors'
import { ACTIONS } from '@/lib/tamagotchi/model'
import { petStore } from '@/lib/tamagotchi/store'

export const runtime = 'nodejs'
const actionBody = z.object({ action: z.enum(ACTIONS) }).strict()
const noCache = { 'Cache-Control': 'no-store' }

async function respond(request: Request, body?: { action: (typeof ACTIONS)[number] }) {
  try {
    pluginBehaviorHost()
    if (!isPluginEnabled('tamagotchi')) return NextResponse.json({ error: 'Tamagotchi is disabled' }, { status: 409 })
    const store = petStore()
    return NextResponse.json({ pet: body ? await store.act(body.action, request.signal) : await store.read() }, { headers: noCache })
  } catch {
    return NextResponse.json({ error: 'Could not access your companion' }, { status: 500 })
  }
}

export async function GET(request: Request) {
  return respond(request)
}

export async function POST(request: Request) {
  const body = actionBody.safeParse(await request.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: 'Choose a valid Tamagotchi action' }, { status: 400 })
  return respond(request, body.data)
}
