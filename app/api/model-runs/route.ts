import { modelRuns } from '@/lib/modelRuns/service'

export async function POST(request: Request) {
  try {
    const { cwd, ...action } = await request.json()
    return Response.json(await modelRuns(cwd, action, request.signal), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Model run failed' }, { status: 400 })
  }
}
