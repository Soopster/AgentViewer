import { bundledThemeStylesheet } from '@/lib/bundledThemeStyles'

export const dynamic = 'force-static'

export function GET() {
  return new Response(bundledThemeStylesheet(), {
    headers: {
      'Content-Type': 'text/css; charset=utf-8',
      // The link carries a content hash, so a changed theme is a new URL.
      'Cache-Control': process.env.NODE_ENV === 'production' ? 'public, max-age=31536000, immutable' : 'no-cache',
    },
  })
}
