import { timeMachine } from '@/lib/timeMachine'

export async function POST(request: Request) {
  try {
    const { cwd, action, input } = await request.json()
    if (typeof cwd !== 'string' || !cwd || !input) throw new Error('Missing repository or request')
    return Response.json({ result: await timeMachine(cwd, action, input, request.signal) })
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'Invalid history request' }, { status: 400 })
  }
}
