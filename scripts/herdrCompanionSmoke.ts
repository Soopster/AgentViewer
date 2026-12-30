import assert from 'node:assert/strict'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createHerdrCli } from '../lib/herdr/cli'
import { sessionIdentityKey } from '../lib/sessionIdentity'
import type { HerdrConversation } from '../lib/herdr/types'

const { mock } = await (0, eval)('import("bun:test")')
const checkout = process.cwd()
const folder = realpathSync(mkdtempSync('/tmp/avh-'))
const cfg = path.join(folder, 'config')
const linked = path.join(folder, 'linked')
const env = {
  ...process.env,
  XDG_CONFIG_HOME: cfg,
  XDG_STATE_HOME: path.join(folder, 'state'),
  XDG_DATA_HOME: path.join(folder, 'data'),
  XDG_CACHE_HOME: path.join(folder, 'cache'),
  HERDR_CONFIG_PATH: path.join(cfg, 'herdr', 'config.toml'),
  HERDR_SOCKET_PATH: undefined,
  HERDR_CLIENT_SOCKET_PATH: undefined,
  PATH: `${folder}:${process.env.PATH}`,
  BRUMBY_HERDR_ROOT: folder,
}
const receipt = path.join(folder, 'launcher-receipt')
const servers: ChildProcess[] = []
const seenCreates: string[] = []
const seenTurns: string[] = []
const instanceReads: string[] = []
let leadRelease: (() => void) | undefined
const sessionId = 'source-conversation'
const secondSession = 'other-conversation'
const herdrText = (name: string, ...args: string[]) => execFileSync('herdr', ['--session', name, ...args], { env, encoding: 'utf8', timeout: 4000 })
const herdr = (name: string, ...args: string[]) => {
  const output = herdrText(name, ...args)
  const value = output.trim() ? JSON.parse(output) : {}
  return value.result ?? value
}
async function until<T>(read: () => T | Promise<T>, description = 'Herdr operation') {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const result = await read()
    if (result) return result
    await new Promise((resolve) => setTimeout(resolve, 30))
  }
  throw new Error(`${description} did not settle`)
}

try {
  writeFileSync(path.join(folder, 'brumby'), `#!/bin/sh\nprintf "%s\\n" "$BRUMBY_HERDR_INTENT" > ${receipt}\nsleep 12\n`, { mode: 0o700 })
  execFileSync('git', ['init', '-q', folder])
  execFileSync('git', ['-C', folder, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--allow-empty', '-qm', 'Fixture'])
  execFileSync('git', ['-C', folder, 'worktree', 'add', '--detach', linked, 'HEAD'], { stdio: 'pipe' })
  process.chdir(folder)
  for (const name of ['alpha', 'beta']) {
    const server = spawn('herdr', ['--session', name, 'server'], { env, stdio: ['ignore', 'ignore', 'inherit'] })
    servers.push(server)
    await until(() => herdr(name, 'status', 'server', '--json').running)
    const { root_pane } = herdr(name, 'workspace', 'create', '--cwd', name === 'alpha' ? folder : linked, '--label', `Worktree ${name}`)
    herdr(name, 'pane', 'report-agent', root_pane.pane_id, '--source', 'fixture', '--agent', 'codex', '--state', name === 'alpha' ? 'blocked' : 'idle')
    herdr(
      name,
      'pane',
      'report-agent-session',
      root_pane.pane_id,
      '--source',
      'herdr:codex',
      '--agent',
      'codex',
      '--agent-session-id',
      name === 'alpha' ? sessionId : secondSession,
      '--session-start-source',
      'startup',
    )
  }
  Object.assign(process.env, { XDG_CONFIG_HOME: cfg, HERDR_CONFIG_PATH: env.HERDR_CONFIG_PATH })
  const cli = createHerdrCli()
  const sessions = await cli.sessions()
  const alpha = sessions.find((session) => session.name === 'alpha')!
  const beta = sessions.find((session) => session.name === 'beta')!
  assert.notEqual(alpha.endpoint, beta.endpoint)
  const [first] = await cli.agents(alpha.endpoint)
  const [second] = await cli.agents(beta.endpoint)
  assert.equal(first.pane, second.pane)
  assert.notEqual(first.terminal, second.terminal)
  assert.equal(first.workspace, 'Worktree alpha')
  assert.equal(first.state, 'blocked')
  assert.equal(first.session?.value, sessionId)
  await assert.rejects(() => cli.focus({ ...first, terminal: second.terminal }), /pane changed/)
  assert.equal((await cli.resolve(second)).session?.value, secondSession)
  await cli.preview(first)
  await cli.focus(first)

  herdr('alpha', 'plugin', 'link', path.join(checkout, 'plugins/herdr'))
  herdr('alpha', 'plugin', 'action', 'invoke', 'brumby.herdr.conversation')
  const overlay = await until(() => {
    const { panes } = herdr('alpha', 'pane', 'list')
    return panes.find((pane: { pane_id: string }) => pane.pane_id !== first.pane)
  }, 'Native plugin overlay').catch((error) => {
    console.error(herdr('alpha', 'plugin', 'log', 'list', '--plugin', 'brumby.herdr'))
    throw error
  })
  const launchedIntent = await until(() => (existsSync(receipt) ? readFileSync(receipt, 'utf8').trim() : ''), 'Native launcher receipt').catch((error) => {
    console.error(herdrText('alpha', 'pane', 'read', overlay.pane_id, '--format', 'text'))
    throw error
  })
  assert.deepEqual(JSON.parse(launchedIntent), { endpoint: alpha.endpoint, pane: first.pane, terminal: first.terminal, view: 'conversation' })
  herdr('alpha', 'plugin', 'pane', 'close', overlay.pane_id)
  assert.equal((await cli.resolve(first)).terminal, first.terminal, 'closing companion leaves source terminal running')

  const instances = await import('../lib/providerInstances')
  await instances.writeProviderInstancesFile({ version: 1, instances: [{ id: 'work', provider: 'codex' }] })
  mock.module('../lib/sessionReads', () => ({
    readViewSessionInfo: async (sessionId: string, provider: string, providerInstanceId: string) => {
      instanceReads.push(providerInstanceId)
      if (sessionId === secondSession && providerInstanceId === 'work') return null
      return { sessionId, provider, providerInstanceId, cwd: folder }
    },
  }))
  mock.module('../lib/sessionBackend', () => ({
    createNewViewSession: async ({ provider }: { provider: string }) => {
      seenCreates.push(provider)
      return { provider, sessionId: 'new-coordinator-lead', cwd: folder, isPending: false }
    },
    streamViewSessionTurn: async ({ sessionId }: { sessionId: string }) => {
      seenTurns.push(sessionId)
      return new Promise((resolve) => {
        leadRelease = () => resolve(new Response(''))
      })
    },
    readViewSessionRunning: () => ({ running: false, pendingPermissions: [] }),
  }))
  const { POST } = await import('../app/api/plugins/herdr/route')
  const { readPluginSettingsFile, writePluginSettingsFile } = await import('../lib/plugins/settingsFile')
  const { withPluginEnabled } = await import('../lib/plugins/enablement')
  const post = (payload: unknown, url = 'http://localhost/api/plugins/herdr') =>
    POST(
      new Request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    )
  assert.equal((await post({ action: 'sessions' })).status, 403)
  writePluginSettingsFile(withPluginEnabled(readPluginSettingsFile(), 'herdr', true))
  const repository = await post({ action: 'repository', target: second })
  assert.equal((await repository.json()).data, linked)
  const result = await post({ action: 'detail', target: first })
  assert.equal(result.status, 200, await result.clone().text())
  const { data: detail } = await result.json()
  assert.equal(detail.cwd, folder)
  assert.deepEqual(instanceReads.sort(), ['codex', 'work'])
  assert.equal(detail.conversations.length, 2)
  const conversation: HerdrConversation = detail.conversations.find((option: HerdrConversation) => option.providerInstanceId === 'work')
  const launch = {
    target: first,
    conversation,
    requestId: crypto.randomUUID(),
    params: { provider: 'codex', providerInstanceId: 'work', baseCwd: folder, prompt: 'Create an isolated fixture team' },
  }
  assert.equal((await post({ action: 'launch', launch: { ...launch, params: { ...launch.params, baseCwd: checkout } } })).status, 409)
  const accepted = await post({ action: 'launch', launch })
  assert.equal(accepted.status, 200, await accepted.clone().text())
  // Discard the first response as a disconnected client would.
  await until(() => seenTurns.length === 1)
  const retry = await post({ action: 'launch', launch })
  assert.equal(retry.status, 200, await retry.clone().text())
  const { data: launched } = await retry.json()
  const coord = await import('../lib/agentCoordination')
  try {
    assert.equal((await post({ action: 'launch', launch: { ...launch, params: { ...launch.params, prompt: 'Different workflow' } } })).status, 409)
    assert.equal((await coord.listProtocolRuns()).length, 1)
    assert.deepEqual(seenCreates, ['codex'])
    assert.deepEqual(seenTurns, ['new-coordinator-lead'])
    assert.equal((await coord.readProtocolCompanionRun(conversation, sessionIdentityKey(conversation))).runId, launched.snapshot.run.id)
    assert.equal((await cli.resolve(first)).session?.value, sessionId)
  } finally {
    leadRelease?.()
    await coord.stopProtocolRun(launched.snapshot.run.id)
  }

  execFileSync('herdr', ['--session', 'beta', 'server', 'stop'], { env, stdio: 'pipe', timeout: 4000 })
  await assert.rejects(() => cli.agents(beta.endpoint), /Start the selected Herdr session/)
  assert.equal((await cli.agents(alpha.endpoint))[0].terminal, first.terminal)
  console.log(
    'Herdr companion smoke passed (live Herdr sockets, named sessions, native launcher, qualified discovery and Coordinator replay with a scripted provider)',
  )
} finally {
  for (const name of ['alpha', 'beta']) {
    try {
      execFileSync('herdr', ['--session', name, 'server', 'stop'], { env, stdio: 'ignore', timeout: 2500 })
    } catch {
      /* fixture already stopped */
    }
  }
  for (const server of servers) server.kill()
  process.chdir(checkout)
  rmSync(folder, { recursive: true, force: true })
}
process.exit(0)
