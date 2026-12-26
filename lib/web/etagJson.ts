import { createHash } from 'node:crypto'

/** JSON the browser revalidates every time: an unchanged answer costs a 304 and no body. */
export function jsonWithEtag(request: Request, body: unknown): Response {
  const text = JSON.stringify(body)
  const etag = `"${createHash('sha1').update(text).digest('base64')}"`
  const headers = { 'Cache-Control': 'private, no-cache', ETag: etag }
  if (request.headers.get('if-none-match')?.replace(/^W\//, '') === etag) return new Response(null, { status: 304, headers })
  return new Response(text, { headers: { ...headers, 'Content-Type': 'application/json' } })
}
