import { recoverTurns } from '@/lib/turnRecovery'

export async function POST(request: Request) {
  const { dismiss } = await request.json()
  return Response.json(await recoverTurns(dismiss), { headers: { 'Cache-Control': 'no-store' } })
}
