import { GET as readProvider } from '../../provider/route'
import { GET as readPlugins } from '../../plugins/route'
import { GET as readSidebarPreferences } from '../../sidebar-preferences/route'
import { GET as readViews } from '../../views/route'
import { GET as readSpaces } from '../../spaces/route'
import { WEB_STARTUP_PATHS, type WebStartupPath } from '@/lib/web/startup'

const readers = {
  '/api/provider': readProvider,
  '/api/plugins': readPlugins,
  '/api/sidebar-preferences': readSidebarPreferences,
  '/api/views': readViews,
  '/api/spaces': readSpaces,
} satisfies Record<WebStartupPath, () => Promise<Response>>

export async function GET() {
  const entries = await Promise.all(
    WEB_STARTUP_PATHS.map(async (path) => {
      try {
        const response = await readers[path]()
        return [path, { ok: response.ok, status: response.status, body: await response.json() }] as const
      } catch {
        return [path, { ok: false, status: 500, body: null }] as const
      }
    }),
  )
  return Response.json(Object.fromEntries(entries), { headers: { 'Cache-Control': 'no-store' } })
}
