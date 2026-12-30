// A session whose folder was deleted (a removed worktree) still reports models, commands and diagnostics.
// OpenCode refuses that location, and every project-level read of the session failed with it.
import assert from 'node:assert/strict'
import { createOpencodeClient } from '@opencode-ai/sdk'
import { createOpencodeClient as createQuestionClient } from '@opencode-ai/sdk/v2'
import { readAtOpenCodeSessionLocation } from '../lib/opencodeSessions'
import { opencodeAdapter } from '../lib/adapters/opencode'
import '../lib/opencodeHarness'

const GONE = '/gone/worktree'
const session = { id: 'session', projectID: 'project', directory: GONE, title: 'Session', version: '2', time: { created: 1, updated: 2 } }
const asked: Array<string | null> = []
const client = createOpencodeClient({
  baseUrl: 'http://agent.invalid',
  throwOnError: true,
  fetch: async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.pathname === '/session/session') return Response.json(session)
    if (url.pathname.endsWith('/message') || url.pathname.endsWith('/children')) return Response.json([])
    if (url.pathname === '/config/providers') {
      asked.push(url.searchParams.get('directory'))
      if (asked.at(-1)) throw new Error(`Location not found: ${GONE}`)
      return Response.json({
        providers: [{ id: 'p', name: 'P', models: { m: { id: 'm', name: 'M', limit: { context: 1, output: 1 }, capabilities: { reasoning: false } } } }],
        default: {},
      })
    }
    throw new Error(`Unexpected request: ${url}`)
  },
})
globalThis.__brumbyOpenCodeRuntimePromise = Promise.resolve({
  client,
  clientV2: createQuestionClient({ baseUrl: 'http://unused.invalid' }),
  server: null,
  generation: 1,
})
globalThis.__openCodeHarness = {
  ensureStarted() {},
  getSnapshot() {
    return null
  },
  async getProjectDiagnostics(directory: string | undefined) {
    if (directory) throw new Error(`Location not found: ${directory}`)
    return {
      agents: [{ name: 'build', mode: 'primary', builtIn: true }],
      commands: [{ name: 'init' }],
      providers: { providers: [], default: {} },
      lsp: [],
      formatters: [],
      mcp: {},
    }
  },
} as unknown as NonNullable<typeof globalThis.__openCodeHarness>

assert.ok((await opencodeAdapter.readModels!('session')).models.length, 'no models for a session whose folder is gone')
assert.deepEqual(asked, [GONE, null], "the session's own folder is asked first")
assert.equal((await opencodeAdapter.readComposerOptions!('session')).currentAgent, 'build')
assert.deepEqual(
  (await opencodeAdapter.readSlashCommands!('session')).map((command) => command.command),
  ['/init'],
)
assert.ok((await opencodeAdapter.readDiagnostics!('session')).sections.length > 1)

// Any other failure is still a failure, and is not retried somewhere else.
let reads = 0
await assert.rejects(
  readAtOpenCodeSessionLocation(session as never, async () => {
    reads += 1
    throw new Error('connection refused')
  }),
  /connection refused/,
)
assert.equal(reads, 1)
console.log('OpenCode missing folder smoke passed')
process.exit(0)
