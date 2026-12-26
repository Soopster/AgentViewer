import { switchProvider } from '@/lib/conversations/service'

export async function POST(request: Request) {
  try {
    return Response.json(await switchProvider(await request.json(), request.signal), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Provider switch failed' }, { status: 400 })
  }
}
