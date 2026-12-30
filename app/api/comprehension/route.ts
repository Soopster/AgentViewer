import { NextResponse } from 'next/server'
import { pluginService } from '@/lib/plugins/services/web'

// Comprehension debt. GET ?cwd=<dir>: the report for the repository holding
// <dir>. POST { file, lines, cwd? } records lines a person had on screen (with
// cwd, file may be relative to the top of its checkout, as a diff names it); POST
// { file, all: true } marks the whole file read.
export async function GET(request: Request) {
  const cwd = new URL(request.url).searchParams.get('cwd')?.trim() || null
  try {
    return NextResponse.json(await pluginService('comprehension').readComprehensionReport(cwd ?? process.cwd()))
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown error' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { file?: unknown; lines?: unknown; all?: unknown; cwd?: unknown } | null
  const file = typeof body?.file === 'string' ? body.file : null
  if (!file) return NextResponse.json({ error: 'file is required' }, { status: 400 })
  if (body?.all === true) return NextResponse.json({ added: await pluginService('comprehension').markFileSeen(file) })
  const lines = Array.isArray(body?.lines) ? body.lines.filter((line): line is string => typeof line === 'string').slice(0, 20_000) : []
  const cwd = typeof body?.cwd === 'string' && body.cwd ? body.cwd : undefined
  return NextResponse.json({ added: await pluginService('comprehension').noteCodeSeen(file, lines, cwd) })
}
