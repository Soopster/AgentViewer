import { readPluginPermissionHistory } from '@/lib/plugins/permissionHistory'
import { pluginRuntimeCapabilities } from '@/lib/plugins/runtimeEvents'
import { NextRequest, NextResponse } from 'next/server'
import { decodeModAppSnapshot, type ModAppSnapshot } from '@/lib/plugins/modApp'
import { readModDiagnostics, type ModDiagnostic } from '@/lib/plugins/modDiagnostics'
import { localPluginDiscovery } from '@/lib/plugins/localPlugins'
import { readPluginSettingsFile } from '@/lib/plugins/settingsFile'
import { writeAppInspection, readAppInspections } from '@/lib/plugins/appInspection.mjs'

export async function GET(request: NextRequest) {
  return NextResponse.json(
    {
      instances: readAppInspections(request.nextUrl.searchParams.get('instance') ?? undefined),
      diagnostics: readModDiagnostics(),
      permissionHistory: readPluginPermissionHistory(),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
// A receipt refers only to the validated, immutable rows of one browser tab.
// A restart, another worker or eviction simply requires a fresh full POST.
const catalogs = new Map<string, { token: string; sessions: ModAppSnapshot['sessions']; timer: NodeJS.Timeout }>()
function forgetCatalog(id: string) {
  clearTimeout(catalogs.get(id)?.timer)
  catalogs.delete(id)
}
export async function POST(request: NextRequest) {
  const raw = await request.text().catch(() => '')
  let body
  try {
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const compact = typeof body?.sessionsToken === 'string'
  let app = decodeModAppSnapshot(compact ? { ...body.fields, sessions: undefined } : body?.app)
  if (!app || app.renderer !== 'web') return NextResponse.json({ error: 'A Web app snapshot is required' }, { status: 400 })
  let sessionsToken: string | undefined
  if (compact) {
    const cached = catalogs.get(app.instanceId)
    if (!cached || cached.token !== body.sessionsToken) return NextResponse.json({ retry: true }, { status: 409 })
    app = { ...app, sessions: cached.sessions }
    sessionsToken = cached.token
  } else if (app.sessions.length && raw.length <= 1_000_000) {
    sessionsToken = crypto.randomUUID()
  }
  const discovery = localPluginDiscovery()
  const disabled = new Set(readPluginSettingsFile().disabled)
  const browserErrors: ModDiagnostic[] = (Array.isArray(body?.diagnostics) ? body.diagnostics.slice(-50) : []).flatMap((entry: ModDiagnostic | null) =>
    entry && typeof entry.pluginId === 'string' && typeof entry.contribution === 'string' && typeof entry.message === 'string'
      ? [
          {
            pluginId: entry.pluginId.slice(0, 48),
            contribution: entry.contribution.slice(0, 128),
            message: entry.message.slice(0, 1000),
            at: Number.isFinite(entry.at) ? entry.at : Date.now(),
            count: Number.isFinite(entry.count) ? entry.count : 1,
          },
        ]
      : [],
  )
  const diagnostics = readModDiagnostics()
  const providers = new Set(app.sessions.map((session) => session.target.provider))
  writeAppInspection({
    ...(Number.isSafeInteger(body?.revision) && body.revision >= 0 ? { revision: body.revision } : {}),
    app,
    modRevision: discovery.revision,
    permissionHistory: readPluginPermissionHistory(),
    runtimeCapabilities: Object.fromEntries(Array.from(providers, (provider) => [provider, pluginRuntimeCapabilities(provider)])),
    mods: discovery.plugins.map(({ manifest }) => ({ id: manifest.id, title: manifest.title, enabled: !disabled.has(manifest.id) })),
    diagnostics: [...diagnostics, ...browserErrors].slice(-50),
    refused: discovery.refused,
  })
  const { instanceId } = app
  forgetCatalog(instanceId)
  if (sessionsToken) {
    const timer = setTimeout(() => catalogs.delete(instanceId), 60_000)
    timer.unref()
    catalogs.set(instanceId, { token: sessionsToken, sessions: app.sessions, timer })
    if (catalogs.size > 4) forgetCatalog(catalogs.keys().next().value!)
  }
  return NextResponse.json({
    sessionsToken,
    diagnostics,
    ...(body?.modRevision !== discovery.revision
      ? { local: { dir: discovery.dir, revision: discovery.revision, plugins: discovery.plugins.map((plugin) => plugin.manifest), refused: discovery.refused } }
      : {}),
  })
}
