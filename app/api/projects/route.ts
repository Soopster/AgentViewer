import { NextResponse } from 'next/server'
import { applyPluginSettings, isPluginEnabled } from '@/lib/plugins/enablement'
import { readPluginSettingsFile } from '@/lib/plugins/settingsFile'
import type { ProjectOperation } from '@/lib/projects/model'
import { nativeProjects } from '@/lib/projects/native'

export const runtime = 'nodejs'

async function answer(run: () => Promise<unknown>) {
  try {
    applyPluginSettings(readPluginSettingsFile())
    if (!isPluginEnabled('projects')) throw new Error('Projects is disabled')
    return NextResponse.json({ result: await run() }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 })
  }
}

const UPLOAD_MAX = 10_000_000

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const project = searchParams.get('project'),
    file = searchParams.get('file'),
    conversation = searchParams.get('conversation')
  if (project && file) {
    try {
      const { readProjectFile } = await import('@/lib/projects/memory')
      // Always a download: an agent wrote it, and it must never run as a page of this app.
      return new Response(new Uint8Array(await readProjectFile(project, file)), {
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file)}`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      })
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 404 })
    }
  }
  if (project && searchParams.has('recent')) return answer(() => nativeProjects.recent(project))
  if (project && conversation) return answer(() => nativeProjects.conversation(project, conversation === 'coordinator' ? null : conversation))
  return answer(() => (project ? nativeProjects.detail(project) : nativeProjects.read()))
}

export function POST(request: Request) {
  return answer(async () => nativeProjects.apply((await request.json()) as ProjectOperation))
}

/** The raw bytes of one file, to keep among a project's files. */
export function PUT(request: Request) {
  return answer(async () => {
    const { searchParams } = new URL(request.url)
    const project = searchParams.get('project') ?? '',
      name = searchParams.get('file') ?? ''
    if (Number(request.headers.get('content-length') ?? 0) > UPLOAD_MAX) throw new Error(`${name} is over 10 MB`)
    const [{ saveUpload }, { resolveProject }] = await Promise.all([import('@/lib/projects/memory'), import('@/lib/projects/service')])
    const { id } = await resolveProject(project)
    await saveUpload(id, name, new Uint8Array(await request.arrayBuffer()), searchParams.get('replace') === '1')
    return { message: `Added ${name}` }
  })
}
