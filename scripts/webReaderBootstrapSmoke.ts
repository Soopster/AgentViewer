import assert from 'node:assert/strict'
import { readWebReaderSection, WEB_READER_SECTIONS } from '../lib/web/readerBootstrap'

const fetchBefore = globalThis.fetch
const calls: string[] = []
try {
  globalThis.fetch = async input => {
    const url = new URL(String(input), 'http://localhost')
    calls.push(url.pathname + url.search)
    if (url.searchParams.get('providerInstanceId') === 'legacy') {
      return url.pathname.endsWith('/reader') ? Response.json(null, { status: 404 }) : Response.json({ legacy: true })
    }
    return Response.json({
      info: { status: 200, ok: true, body: { instance: url.searchParams.get('providerInstanceId') } },
      bookmarks: { status: 200, ok: true, body: { ids: [] } },
      composer: { status: 200, ok: true, body: { agents: [] } },
      commands: { status: 500, ok: false, body: { error: 'fixture' } },
    })
  }
  const session = { sessionId: 'saved/session', provider: 'codex' as const, providerInstanceId: 'work' }
  const sections = await Promise.all(WEB_READER_SECTIONS.map(section => readWebReaderSection(session, section)))
  assert.equal(calls.length, 1)
  assert.equal(calls[0], '/api/sessions/saved%2Fsession/reader?provider=codex&providerInstanceId=work')
  assert.deepEqual(sections[0].body, { instance: 'work' })
  assert.equal(sections[3].status, 500, 'a section failure preserves its status without repeating the read')
  assert.deepEqual((await readWebReaderSection({ ...session, providerInstanceId: 'personal' }, 'info')).body, { instance: 'personal' })
  assert.deepEqual((await readWebReaderSection({ ...session, providerInstanceId: 'legacy' }, 'commands')).body, { legacy: true })
} finally {
  globalThis.fetch = fetchBefore
}
console.log('Web reader bootstrap: shared qualified request, isolated sections, and individual route fallback passed')
