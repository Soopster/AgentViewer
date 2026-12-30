import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
// @ts-expect-error The app's type environment excludes Bun.
import { mock } from 'bun:test'
import type { AgentProvider, SessionMessage } from '../lib/types'
import type { PluginSessionRef } from '../lib/plugins/bookmarks'

const original = process.cwd()
const dir = mkdtempSync(path.join(tmpdir(), 'brumby-conversation-'))
const data = path.join(dir, '.brumby-data')
mkdirSync(data)
process.chdir(dir)
process.env.BRUMBY_PLUGINS_DIR = path.join(dir, 'plugins')
process.env.BRUMBY_CONVERSATIONS_DIR = path.join(data, 'conversations')
process.env.BRUMBY_PLUGIN_SETTINGS = path.join(data, 'plugins.json')
writeFileSync(process.env.BRUMBY_PLUGIN_SETTINGS, JSON.stringify({ version: 1, disabled: ['project-memory'] }))
process.env.BRUMBY_RECOVERY_DIR = path.join(data, 'turns')
writeFileSync(
  path.join(data, 'provider-instances.json'),
  JSON.stringify({ version: 1, instances: [{ provider: 'codex', id: 'work', displayName: 'Work', environment: { SAMPLE: 'secret-config' } }] }),
)
const message = (role: 'user' | 'assistant', text: string, uuid: string, session = 'same'): SessionMessage => ({
  type: role,
  session_id: session,
  uuid,
  parent_tool_use_id: null,
  message: { role, content: text },
})
const originalRows = [
  message('user', 'First instruction', '1'),
  message('assistant', 'Answer', '2'),
  message('user', 'First instruction', '3'),
  message('assistant', 'Second answer', '4'),
]
const rows = new Map([['claude', originalRows]])
const sent: string[] = []
let reject = true
try {
  const { portableRows, historyContext } = await import('../lib/conversations/history')
  const tool = message('assistant', '', 'tool')
  tool.message.content = [
    { type: 'thinking', thinking: 'private' },
    { type: 'tool_use', name: 'Read', id: 't', input: { path: 'private' } },
    { type: 'tool_result', tool_use_id: 't', content: 'private', is_error: true },
  ]
  const portable = portableRows([tool, message('user', 'Bearer ABCDE', 'token')])
  assert.deepEqual(
    portable.map((row) => row.text),
    ['[Read failed]', 'Bearer [redacted]'],
  )
  const bounded = historyContext(
    [
      {
        source: { provider: 'claude', sessionId: 'a' },
        rows: [
          { role: 'user', text: 'original task' },
          { role: 'assistant', text: '<'.repeat(100000) },
          { role: 'user', text: 'newest question' },
        ],
      },
    ],
    'preview',
  )
  assert.ok(bounded.length < 32500 && bounded.includes('original task') && bounded.includes('newest question'))
  const { currentProviderInstanceId, withProviderInstance } = await import('../lib/providerInstances')
  const registry = await import('../lib/extensions/providers/registry')
  const getSessionAdapter = async (provider: AgentProvider) => ({
    readSessionInfo: async (sessionId: string) => ({ sessionId, provider, summary: 'Original title', cwd: dir }),
    readAllMessages: async () => ({ messages: rows.get(currentProviderInstanceId(provider)) ?? [] }),
    listSessions: async () =>
      rows.has(currentProviderInstanceId(provider)) ? [{ provider, sessionId: provider === 'codex' ? 'real' : 'same', cwd: dir }] : [],
  })
  mock.module('../lib/extensions/providers/registry', () => ({
    ...registry,
    getSessionAdapter,
    getProviderRuntime: async (provider: AgentProvider) => ({
      createSession: async ({ cwd }: { cwd: string }) => ({ provider, sessionId: 'same', cwd, isPending: provider === 'codex' }),
      streamTurn: async ({ body }: { body: { message: string; cwd: string; isPendingSession: boolean } }) => {
        const instance = currentProviderInstanceId(provider)
        assert.equal(body.cwd, dir)
        sent.push(body.message)
        const headers = { 'Content-Type': 'text/event-stream' }
        if (reject) return new Response('event: error\ndata: {"error":"busy"}\n\n', { headers })
        const id = provider === 'codex' ? 'real' : 'same'
        const history = rows.get(instance) ?? []
        rows.set(instance, [
          ...history,
          message('user', body.message, 'u' + history.length, id),
          message('assistant', provider + ' reply', 'a' + history.length, id),
        ])
        return new Response(['session', 'turn-accepted'].map((event) => 'event: ' + event + '\ndata: ' + JSON.stringify({ sessionId: id }) + '\n\n').join(''), {
          headers,
        })
      },
    }),
  }))
  mock.module('../lib/adapters/registry', () => ({ getSessionAdapter }))
  const { switchProvider } = await import('../lib/conversations/service')
  const { partFor, segments } = await import('../lib/conversations/store')
  const { setRunningSession, clearRunningSession } = await import('../lib/sessionRuntime')
  const { listViewSessionMessageWindow, listViewSessions, streamViewSessionTurn } = await import('../lib/sessionBackend')
  const read = (target: PluginSessionRef, offset = 0) =>
    listViewSessionMessageWindow(target.sessionId, { limit: 100, offset }, target.provider, target.providerInstanceId)
  const send = async (target: PluginSessionRef, message: string) =>
    withProviderInstance(target.providerInstanceId, target.provider, async () => {
      const result = await streamViewSessionTurn({
        provider: target.provider,
        sessionId: target.sessionId,
        signal: new AbortController().signal,
        body: { message, cwd: dir },
      })
      const text = await result.text()
      assert.equal(result.status, 200, text)
      return text
    })
  const source = { provider: 'claude' as const, sessionId: 'same' }
  setRunningSession('same', { provider: 'claude', interrupt: async () => {} })
  await assert.rejects(switchProvider({ source }), /finish/)
  clearRunningSession('same')
  const first = await switchProvider({ source })
  assert.ok(first.providers.some((p) => p.id === 'work'))
  assert.ok(!JSON.stringify(first).includes('secret-config'))
  await assert.rejects(switchProvider({ source, destination: 'work', revision: 'stale' }), /changed/)
  const moved = await switchProvider({ source, destination: 'work', revision: first.revision })
  assert.equal(moved.opened?.isPending, true)
  const pending = { provider: 'codex' as const, providerInstanceId: 'work', sessionId: 'same' }
  assert.equal((await read(pending)).total, 4)
  assert.equal((await read({ ...pending, providerInstanceId: 'codex' })).total, 0)
  assert.ok((await listViewSessions({ provider: 'all', offset: 0, limit: 100 })).some((s) => s.conversationId === moved.conversationId && s.isPending))
  const { conversationList } = await import('../lib/conversations/store')
  const listed = [source, { ...source, sessionId: 'another' }, { ...source, sessionId: 'last' }]
  const options = { provider: 'all', instances: new Set(['work', 'claude']), limit: 1 }
  for (const [offset, expected] of ['same', 'another', 'last'].entries()) {
    const page = await conversationList(listed, { ...options, offset })
    assert.equal(page[0].sessionId, expected)
    if (!offset) assert.equal(page[0].providerInstanceId, 'work')
  }
  assert.match(await send(pending, 'Continue'), /busy/)
  reject = false
  await send(pending, 'Continue')
  assert.equal(sent[0], sent[1])
  assert.match(sent[1], /First instruction/)
  const codex = { ...pending, sessionId: 'real' }
  assert.equal(await partFor(pending), undefined)
  assert.equal((await partFor(codex))?.thread.needsHistory, false)
  await send(codex, 'Continue again')
  assert.equal(sent[2], 'Continue again')
  const page = await read(codex, 4)
  assert.equal(page.total, 8)
  assert.equal(page.messages[0].message.content, 'Continue')
  const next = await switchProvider({ source: codex })
  const final = await switchProvider({ source: codex, destination: 'opencode', revision: next.revision })
  assert.equal(final.conversationId, moved.conversationId)
  assert.equal(final.opened?.cwd, dir)
  const open = { provider: 'opencode' as const, sessionId: 'same' }
  await send(open, 'Finish')
  assert.match(sent[3], /First instruction/)
  assert.match(sent[3], /Continue again/)
  assert.equal(sent[3].match(/<av_history /g)?.length, 1)
  const transcript = (await read(open)).messages
  assert.equal(transcript.length, 10)
  assert.equal(new Set(transcript.map((row) => row.uuid)).size, 10)
  assert.ok(!JSON.stringify(transcript).includes('<av_history'))
  assert.equal((await switchProvider({ source })).latest?.provider, 'opencode')
  const part = (await partFor(open))!
  assert.equal((await segments(part)).length, 2)
  const restart = spawnSync(
    process.execPath,
    [
      '-e',
      `
    const store = await import(${JSON.stringify(path.join(original, 'lib/conversations/store.ts'))})
    const part = await store.partFor(${JSON.stringify(open)})
    console.log(part.thread.id, (await store.segments(part)).length)
  `,
    ],
    { cwd: dir, encoding: 'utf8' },
  )
  assert.equal(restart.stdout.trim(), moved.conversationId + ' 2', restart.stderr)
  console.log('Conversation switch passed: Claude → work Codex → OpenCode, pending promotion, retries, pagination, account isolation, restart')
} finally {
  mock.restore()
  process.chdir(original)
  rmSync(dir, { recursive: true, force: true })
}
