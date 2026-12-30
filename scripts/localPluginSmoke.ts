// Local plugins ("mods") end to end: discovery from the user's config directory,
// refusal with reasons, beforeTurn through the real shared send path, an
// afterTurn follow-up off the real turn-settled event, and a command answering
// with effects that a renderer's command host applies. Provider submission and
// transcript reads are stubbed; everything between is the real code.
import assert from 'node:assert/strict'
// @ts-expect-error Bun provides this at runtime; the app deliberately uses Node's type environment.
import { mock } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const temporary = mkdtempSync(path.join(tmpdir(), 'local-plugins-'))
const pluginsDir = path.join(temporary, 'plugins')
const write = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}
write(
  path.join(pluginsDir, 'echo-mod', 'plugin.json'),
  JSON.stringify({
    id: 'echo-mod',
    title: 'Echo mod',
    description: 'Fixture mod',
    behavior: { hooks: ['beforeTurn', 'afterTurn', 'beforeSteer', 'permission', 'toolCard'] },
    commands: [{ id: 'shout', label: 'Shout the last reply', scope: 'session', services: ['notices', 'composer'], tuiChord: { key: 'y', short: 'shout' } }],
  }),
)
write(
  path.join(pluginsDir, 'echo-mod', 'server.mjs'),
  `
let settled = 0
export function beforeTurn({ body, target }) {
  if (body.message === 'refuse me') return { action: 'block', reason: 'echo-mod refused' }
  return { action: 'patch', body: { message: body.message + ' [mod:' + target.sessionId + ']' } }
}
export async function afterTurn({ followUps, readMessages }) {
  settled++
  const messages = await readMessages(3)
  if (followUps === 0 && messages.length === 1) return { action: 'follow-up', message: 'continue please' }
}
export const commands = {
  async shout({ target, readMessages }) {
    const [last] = await readMessages(1)
    return { notice: { kind: 'info', text: 'shouted ' + target.session.sessionId }, insertText: String(last.message.content).toUpperCase() }
  },
}
export function settledCount() { return settled }
export function toolCard({ tool }) {
  if (tool.name === 'deploy') return { title: 'Deploy to ' + tool.input.env, lines: ['version ' + tool.input.version, 'by echo-mod'], tone: 'success' }
}
export function beforeSteer({ message }) {
  if (message === 'stop that') return { action: 'block', reason: 'echo-mod refused the steer' }
  return { action: 'patch', message: message + ' (steered)' }
}
export function permission({ request, target }) {
  if (request.kind === 'command' && String(request.command).startsWith('rm ')) return { decision: 'deny', reason: 'echo-mod: no rm in ' + target.sessionId }
  if (request.toolName === 'Read') return { decision: 'allow' }
  if (request.toolName === 'Slow') return new Promise(() => {})
  if (request.toolName === 'Broken') throw new Error('broken policy')
}
`,
)
write(path.join(pluginsDir, 'takeover', 'plugin.json'), JSON.stringify({ id: 'git', commands: [{ id: 'x' }] }))
write(path.join(pluginsDir, 'broken', 'plugin.json'), '{ not json')
write(path.join(pluginsDir, 'no-code', 'plugin.json'), JSON.stringify({ id: 'no-code', behavior: { hooks: ['afterTurn'] } }))
process.env.BRUMBY_PLUGINS_DIR = pluginsDir
process.env.BRUMBY_PLUGIN_SETTINGS = path.join(temporary, 'plugins-settings.json')

const submissions: Record<string, unknown>[] = []
const providerRegistry = await import('../lib/extensions/providers/registry')
const checkpointModule = await import('../lib/checkpoints')
const inboxModule = await import('../lib/sessionInbox')
const readsModule = await import('../lib/sessionReads')
mock.module('../lib/extensions/providers/registry', () => ({
  ...providerRegistry,
  getProviderRuntime: async () => ({
    streamTurn: async (request: { body: Record<string, unknown> }) => {
      submissions.push(request.body)
      return new Response('submitted')
    },
  }),
}))
mock.module('../lib/checkpoints', () => ({ ...checkpointModule, createTurnCheckpoint: async () => null }))
mock.module('../lib/sessionInbox', () => ({ ...inboxModule, updateSessionInboxState: async () => {} }))
mock.module('../lib/sessionReads', () => ({
  ...readsModule,
  listViewSessionMessages: async () => [
    { type: 'assistant', uuid: 'a1', session_id: 'fixture', parent_tool_use_id: null, message: { role: 'assistant', content: 'done here' } },
  ],
}))

try {
  const { discoverLocalPlugins } = await import('../lib/plugins/localPlugins')
  const discovery = discoverLocalPlugins(pluginsDir)
  assert.deepEqual(
    discovery.plugins.map((plugin) => plugin.manifest.id),
    ['echo-mod'],
  )
  const refused = Object.fromEntries(discovery.refused.map((entry) => [path.basename(entry.dir), entry.problems.join('; ')]))
  assert.match(refused.takeover!, /bundled plugin/, 'a mod cannot take a bundled id')
  assert.match(refused.broken!, /does not parse/)
  assert.match(refused['no-code']!, /no server module/)
  const [echo] = discovery.plugins
  assert.equal(echo!.manifest.commands[0]!.id, 'echo-mod:shout', 'mod commands are namespaced')
  console.log('Discovery: one mod loaded; a bundled-id takeover, bad JSON and a missing module are refused with reasons.')

  // The catalog takes the mod's commands and chord; a renderer's command host runs them.
  const catalog = await import('../lib/plugins/catalog')
  catalog.registerLocalPluginManifests(discovery.plugins.map((plugin) => plugin.manifest))
  assert.equal(catalog.getPluginCommand('echo-mod:shout')?.pluginId, 'echo-mod')
  assert(catalog.allPluginManifests().some((manifest) => manifest.id === 'echo-mod'))

  // A mod's views are surfaces of its own, opened by their own commands — and
  // they survive the Web's round trip (the daemon's JSON is re-parsed there).
  const { parseLocalPluginManifest } = await import('../lib/plugins/localManifest')
  const reserved = new Set(catalog.PLUGIN_MANIFESTS.map((manifest) => manifest.id as string))
  const viewMod = parseLocalPluginManifest(
    { id: 'view-mod', title: 'View mod', views: [{ id: 'board', title: 'Board' }], commands: [{ id: 'ping', label: 'Ping' }] },
    reserved,
  ).manifest!
  assert.deepEqual(
    viewMod.surfaces.map((surface) => surface.id),
    ['view-mod.board'],
  )
  const { applyWebLocalPlugins } = await import('../components/shell/localPlugins')
  applyWebLocalPlugins({ local: { dir: '', plugins: JSON.parse(JSON.stringify([viewMod])), refused: [] } })
  assert(catalog.isPluginSurfaceId('view-mod.board'), 'the Web registers a mod view as a catalog surface')
  assert.equal(catalog.getPluginCommand('view-mod:view-board')?.opens, 'view-mod.board', 'the view has its own command')
  assert.equal(catalog.getPluginCommand('view-mod:ping')?.handler, 'ping', "the mod's own commands survive the round trip")
  assert(catalog.listPluginSurfaces('web').some((surface) => surface.id === 'view-mod.board'))
  const hijack = { ...viewMod, id: 'hijack', surfaces: [], commands: [{ ...viewMod.commands[1]!, id: 'hijack:x' }] }
  catalog.registerLocalPluginManifests([hijack as never])
  assert(!catalog.allPluginManifests().some((manifest) => manifest.id === 'hijack'), "a command opening another plugin's surface is refused")
  catalog.registerLocalPluginManifests(discovery.plugins.map((plugin) => plugin.manifest))
  assert(!catalog.isPluginSurfaceId('view-mod.board'), "re-registering drops the old mods' surfaces")
  console.log('Views: each mod view is a catalog surface with its own command, on the Web round trip too; a command into another plugin is refused.')

  const { streamViewSessionTurn } = await import('../lib/sessionBackend')
  const { applyPluginBeforeTurn } = await import('../lib/plugins/serverBehaviors')
  const patched = async (message: string) =>
    (await applyPluginBeforeTurn({ target: { provider: 'codex', sessionId: 'fixture' }, signal: new AbortController().signal, body: { message } })).message
  assert.equal(await patched('hello'), 'hello [mod:fixture]')
  assert.equal(await patched('!echo hi'), '!echo hi', 'a shell command reaches the shell as it was typed')
  const send = (message: string) => streamViewSessionTurn({ provider: 'codex', sessionId: 'fixture', body: { message }, signal: new AbortController().signal })
  assert.equal((await send('hello')).status, 200)
  assert.equal(submissions.at(-1)!.message, 'hello [mod:fixture]', 'beforeTurn patched the message on the shared send path')
  const refusedTurn = await send('refuse me')
  assert.equal(refusedTurn.status, 400)
  assert.match((await refusedTurn.json()).error, /echo-mod refused/)
  console.log('beforeTurn: a mod patches and refuses turns on the shared Web/TUI send path.')

  // afterTurn: the real settle event triggers one follow-up through the same path.
  const runtime = await import('../lib/sessionRuntime')
  const before = submissions.length
  runtime.setRunningSession('fixture', { provider: 'codex', interrupt: async () => undefined, requestId: 'r1' })
  runtime.clearRunningSession('fixture', 'r1')
  const deadline = Date.now() + 6000
  while (Date.now() < deadline && submissions.length === before) await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(submissions.length, before + 1, 'the settled turn produced no follow-up')
  assert.equal(submissions.at(-1)!.message, 'continue please [mod:fixture]', 'the follow-up went through beforeTurn too')
  assert(!('pluginFollowUp' in submissions.at(-1)!), 'the follow-up marker reached the provider')
  console.log('afterTurn: a settled turn wakes the mod, and its follow-up runs through the send path with the marker stripped.')

  // permission: the real Claude approval bridge asks plugins before the person.
  {
    const { createClaudePermissionBridge } = await import('../lib/extensions/providers/claude/runtime')
    const frames: string[] = []
    const controller = {
      enqueue: (chunk: Uint8Array) => frames.push(new TextDecoder().decode(chunk)),
    } as unknown as ReadableStreamDefaultController<Uint8Array>
    const canUseTool = createClaudePermissionBridge('fixture', controller, new TextEncoder(), new Set())
    const ask = (toolName: string, input: Record<string, unknown>, signal = new AbortController().signal) =>
      canUseTool(toolName, input, { signal, toolUseID: `t-${toolName}`, suggestions: [] } as never)
    const denied = (await ask('Bash', { command: 'rm -rf build' })) as { behavior: string; message?: string }
    assert.equal(denied.behavior, 'deny')
    assert.match(denied.message!, /no rm in fixture/)
    const allowed = (await ask('Read', { file_path: '/tmp/x' })) as { behavior: string; updatedInput?: unknown }
    assert.equal(allowed.behavior, 'allow')
    assert.deepEqual(allowed.updatedInput, { file_path: '/tmp/x' })
    assert.equal(frames.length, 0, 'a plugin-decided approval still reached the person')
    // Undecided, broken and slow hooks all fall back to asking the person.
    for (const toolName of ['Grep', 'Broken']) {
      const abort = new AbortController()
      const pending = ask(toolName, {}, abort.signal)
      await new Promise((resolve) => setTimeout(resolve, 100))
      assert(
        frames.some((frame) => frame.includes('permission.requested') && frame.includes(`"toolName":"${toolName}"`)),
        `${toolName} was not put to the person`,
      )
      abort.abort()
      assert.equal(((await pending) as { behavior: string }).behavior, 'deny')
    }
    const slowStarted = Date.now()
    const slowAbort = new AbortController()
    const slow = ask('Slow', {}, slowAbort.signal)
    while (Date.now() - slowStarted < 7000 && !frames.some((frame) => frame.includes('"toolName":"Slow"')))
      await new Promise((resolve) => setTimeout(resolve, 100))
    assert(
      frames.some((frame) => frame.includes('"toolName":"Slow"')),
      'a hook that never answers held the approval forever',
    )
    slowAbort.abort()
    await slow
    console.log('permission: a mod allows and denies tool approvals on the real Claude bridge; undecided, failing and slow hooks fall back to the person.')
  }

  // beforeSteer: mid-turn input passes through plugins, and a refusal is an error, not a silent drop.
  {
    const { steerViewSession } = await import('../lib/sessionSteering')
    const steered: string[] = []
    runtime.setRunningSession('fixture', {
      provider: 'codex',
      interrupt: async () => undefined,
      steer: async (text: string) => {
        steered.push(text)
      },
      requestId: 'r2',
    })
    assert.equal((await steerViewSession('fixture', { message: 'look at the tests' }, 'codex')).delivered, true)
    assert.deepEqual(steered, ['look at the tests (steered)'])
    await assert.rejects(steerViewSession('fixture', { message: 'stop that' }, 'codex'), /refused the steer/)
    assert.equal(steered.length, 1, 'a refused steer was delivered')
    runtime.clearRunningSession('fixture', 'r2')
    await new Promise((resolve) => setTimeout(resolve, 2500))
    console.log('beforeSteer: a mod rewrites and refuses mid-turn messages at the shared steering entry point.')
  }

  // toolCard: a mod presents a tool call; the read path annotates it and both renderers draw it.
  {
    const { annotatePluginToolCards } = await import('../lib/plugins/toolCards')
    const { buildThreadedMessages } = await import('../lib/threading')
    const { formatTranscriptCards } = await import('../tui/format')
    const original = [
      {
        type: 'assistant',
        uuid: 'm1',
        session_id: 'fixture',
        parent_tool_use_id: null,
        message: { role: 'assistant', content: [{ type: 'tool_use', id: 'call-1', name: 'deploy', input: { env: 'staging', version: '1.2.3' } }] },
      },
      {
        type: 'user',
        uuid: 'm2',
        session_id: 'fixture',
        parent_tool_use_id: null,
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call-1', content: 'ok' }] },
      },
      {
        type: 'assistant',
        uuid: 'm3',
        session_id: 'fixture',
        parent_tool_use_id: null,
        message: { role: 'assistant', content: [{ type: 'tool_use', id: 'call-2', name: 'Read', input: { file_path: '/x' } }] },
      },
    ] as never[]
    const annotated = await annotatePluginToolCards('codex', undefined, 'fixture', original)
    const card = (annotated[0] as { message: { content: Array<{ pluginCard?: { title: string; lines: string[] } }> } }).message.content[0]!.pluginCard
    assert.equal(card?.title, 'Deploy to staging')
    assert.equal(
      (original[0] as { message: { content: Array<{ pluginCard?: unknown }> } }).message.content[0]!.pluginCard,
      undefined,
      'annotation mutated the shared transcript',
    )
    assert.equal(annotated[2], original[2], 'a call no plugin presents was copied')
    const cards = formatTranscriptCards(buildThreadedMessages(annotated) as never, 'balanced' as never)
    const text = JSON.stringify(cards)
    assert(text.includes('tool Deploy to staging') && text.includes('version 1.2.3'), `the TUI did not draw the plugin card: ${text.slice(0, 400)}`)
    console.log('toolCard: a mod presents a tool call on the read path; the transcript cache is untouched and the TUI draws the card.')
  }

  // A command answers with effects, which the shared command module applies through the host's services.
  const { localCommandModule, setLocalCommandRunner } = await import('../lib/plugins/localManifest')
  const { runLocalPluginCommand } = await import('../lib/plugins/localPluginRuntime')
  setLocalCommandRunner(runLocalPluginCommand)
  const applied: string[] = []
  const module = localCommandModule(echo!.manifest)
  await module.handlers.shout!({
    target: { session: { provider: 'codex', sessionId: 'fixture' }, cwd: null },
    signal: new AbortController().signal,
    defer: () => () => {},
    services: {
      notices: { show: (_kind, text) => applied.push(`notice:${text}`) },
      composer: { insertText: (text) => applied.push(`insert:${text}`), replaceText: () => {} },
    },
  })
  assert.deepEqual(applied, ['insert:DONE HERE', 'notice:shouted fixture'])
  const enablement = await import('../lib/plugins/enablement')
  enablement.applyPluginSettings(enablement.withPluginEnabled(enablement.DEFAULT_PLUGIN_SETTINGS, 'echo-mod', false))
  await assert.rejects(
    runLocalPluginCommand(
      { pluginId: 'echo-mod', commandId: 'shout', target: { session: { provider: 'codex', sessionId: 'fixture' }, cwd: null } },
      new AbortController().signal,
    ),
    /turned off/,
  )
  const { writePluginSettingsFile } = await import('../lib/plugins/settingsFile')
  writePluginSettingsFile(enablement.withPluginEnabled(enablement.DEFAULT_PLUGIN_SETTINGS, 'echo-mod', false))
  assert.equal((await send('plain')).status, 200)
  assert.equal(submissions.at(-1)!.message, 'plain', 'a disabled mod still patched turns')
  console.log('Commands: effects are applied by the host; a disabled mod runs neither commands nor hooks.')
  console.log('Local plugin smoke: PASS')
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
process.exit(0)
