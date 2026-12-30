import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { mkdtempSync, realpathSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills'
import assert from 'node:assert/strict'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { COORDINATOR_MCP_TOOL_NAMES } from '../bin/brumby-coordinator-tools.mjs'
import { COORD_TOOL_SPECS } from '../lib/coordinatorToolContract.mjs'

const SESSION_MCP_TOOL_NAMES = Object.freeze([
  'review_read',
  'review_apply',
  'review_reload',
  'search_sessions',
  'list_sessions',
  'message_session',
  'get_session_transcript',
  'set_bookmark',
  'post_attention',
])

const seen = []
const reviewState = {
  version: 1,
  sequence: 1,
  source: 'working',
  document: { revision: 'review-rev', files: ['a.ts'], hunks: [] },
  notes: [],
  decisions: [],
  views: [{ id: 'view-1', surface: 'tui', seenAt: Date.now(), revision: 'review-rev' }],
  receipts: [],
}
let coordinatorTask = null
let coordinatorMessage = null
const daemon = createServer(async (request, response) => {
  const body = await new Promise((resolve) => {
    let value = ''
    request.setEncoding('utf8')
    request.on('data', (chunk) => {
      value += chunk
    })
    request.on('end', () => resolve(value ? JSON.parse(value) : null))
  })
  seen.push({ method: request.method, url: request.url, body })
  response.setHeader('Content-Type', 'application/json')

  if (request.method === 'GET' && request.url?.startsWith('/api/review?')) {
    response.end(JSON.stringify(reviewState))
    return
  }
  if (request.method === 'POST' && request.url === '/api/review') {
    response.end(JSON.stringify(reviewState))
    return
  }
  if (request.url?.startsWith('/api/session-index/search?')) {
    response.end(
      JSON.stringify({
        total: 1,
        results: [
          {
            session: { provider: 'claude', sessionId: 'session-1', title: 'Bridge smoke', cwd: '/tmp/project' },
            matches: [{ uuid: 'message-1', type: 'assistant', snippet: 'matching text', timestamp: '2026-07-18T00:00:00Z' }],
          },
        ],
      }),
    )
    return
  }
  if (request.url === '/api/agents?exclude=sender-session') {
    response.end(
      JSON.stringify({
        sessions: [
          {
            sessionId: 'recipient-session',
            name: 'recipient-c0ffee42',
            provider: 'codex',
            running: false,
            cwd: '/tmp/project',
            title: 'Recipient',
          },
        ],
      }),
    )
    return
  }
  if (request.url === '/api/agents/message') {
    response.end(
      JSON.stringify({
        delivered: true,
        mode: 'queued',
        targetSessionId: body.to,
        targetProvider: 'codex',
        targetName: 'recipient-c0ffee42',
      }),
    )
    return
  }
  if (request.url?.startsWith('/api/sessions/session-1/messages?')) {
    response.end(
      JSON.stringify({
        sessionId: 'session-1',
        provider: 'claude',
        offset: 0,
        total: 2,
        messages: [
          {
            type: 'user',
            uuid: 'message-1',
            session_id: 'session-1',
            parent_tool_use_id: null,
            timestamp: '2026-07-18T00:00:00Z',
            provider: 'claude',
            message: { role: 'user', content: 'matching text' },
          },
        ],
      }),
    )
    return
  }
  if (request.url === '/api/sessions/session-1/bookmarks') {
    response.end(JSON.stringify({ ids: ['message-1'] }))
    return
  }
  if (request.url === '/api/sessions/running') {
    response.end(JSON.stringify({ attention: { id: 'attention-1', ...body } }))
    return
  }
  if (request.url === '/.well-known/agent-card.json') {
    response.end(
      JSON.stringify({
        name: 'brumby-coordinator',
        description: 'A gated A2A 1.0 facade over Brumby Coordinator.',
        supportedInterfaces: [
          {
            url: `http://127.0.0.1:${daemon.address().port}/api/a2a`,
            protocolBinding: 'JSONRPC',
            protocolVersion: '1.0',
          },
        ],
        version: '1.0.0',
        capabilities: { streaming: true },
        defaultInputModes: ['text/plain'],
        defaultOutputModes: ['application/json'],
        skills: [{ id: 'submit-coordinator-task', name: 'Submit Coordinator task', description: 'Submit work.', tags: ['coordination'] }],
      }),
    )
    return
  }
  if (request.url === '/api/agent-protocol/external') {
    const participant =
      body?.agentId === 'external-claude'
        ? {
            runId: 'run-1',
            agentId: 'external-claude',
            token: 'token-claude',
            name: 'claude-cli',
            role: 'teammate',
            provider: 'claude',
            cwd: '/tmp/claude',
            serverProtocolVersion: 2,
            negotiatedProtocolVersion: body?.client?.protocolVersion ?? 1,
            capabilities: body?.capabilities ?? {},
          }
        : {
            runId: 'run-1',
            agentId: 'external-codex',
            token: 'token-codex',
            name: 'codex-cli',
            role: 'lead',
            provider: 'codex',
            cwd: '/tmp/codex',
            serverProtocolVersion: 2,
            negotiatedProtocolVersion: body?.client?.protocolVersion ?? 1,
            capabilities: body?.capabilities ?? {},
          }
    const snapshot = {
      run: { id: 'run-1', prompt: 'ship together', status: 'running', provider: 'codex', baseCwd: '/tmp/codex', maxAgents: 4, leadAgentId: 'external-codex' },
      agents: [participant],
      tasks: coordinatorTask ? [coordinatorTask] : [],
      locks: [],
      messages: coordinatorMessage ? [coordinatorMessage] : [],
      events: [],
    }
    if (body?.action === 'create_run') {
      response.end(JSON.stringify({ participant, snapshot, instructions: 'lead instructions' }))
      return
    }
    if (body?.action === 'resume') {
      // As the Coordinator answers: the participant carries its credential
      // (the bridge persists it and strips it), the roster never does.
      const resumed =
        body.agentId === 'external-claude'
          ? { ...participant, agentId: 'external-claude', token: 'token-claude', role: 'teammate', provider: 'claude', name: 'claude-cli' }
          : participant
      const { token: _token, ...rosterEntry } = resumed
      response.end(JSON.stringify({ participant: resumed, snapshot: { ...snapshot, agents: [rosterEntry] } }))
      return
    }
    if (body?.action === 'list_runs') {
      response.end(JSON.stringify({ runs: [snapshot.run] }))
      return
    }
    if (body?.action === 'join_run') {
      const joined = {
        ...participant,
        agentId: 'external-claude',
        token: 'token-claude',
        name: 'claude-cli',
        role: 'teammate',
        provider: 'claude',
        cwd: '/tmp/claude',
      }
      response.end(JSON.stringify({ participant: joined, snapshot: { ...snapshot, agents: [joined] }, instructions: 'teammate instructions' }))
      return
    }
    if (body?.action === 'create_task') {
      coordinatorTask = {
        id: 'task-1',
        runId: 'run-1',
        title: body.title,
        prompt: body.detail,
        status: 'pending',
        paths: body.paths ?? [],
        blockedBy: [],
        createdAt: '2026-07-18T00:00:00Z',
        updatedAt: '2026-07-18T00:00:00Z',
      }
      response.end(
        JSON.stringify({
          runStatus: 'running',
          cursor: 'event-1',
          task: { ...coordinatorTask, claudeAgentPolicy: { detail: 'private-dispatch-policy' } },
          actionable: { runStatus: 'running' },
        }),
      )
      return
    }
    if (body?.action === 'claim_task') {
      coordinatorTask = { ...coordinatorTask, status: 'claimed', ownerAgentId: 'external-claude' }
      response.end(JSON.stringify({ task: coordinatorTask, snapshot: { ...snapshot, tasks: [coordinatorTask] } }))
      return
    }
    if (body?.action === 'send_message') {
      coordinatorMessage = {
        id: 'mail-1',
        runId: 'run-1',
        fromAgentId: 'external-codex',
        toAgentId: 'external-claude',
        body: body.message,
        kind: body.kind ?? 'request',
        priority: body.priority ?? 'normal',
        replyRequired: body.replyRequired === true,
        correlationId: body.correlationId,
        inReplyTo: body.inReplyTo,
        createdAt: '2026-07-18T00:00:00Z',
      }
      response.end(JSON.stringify({ ...snapshot, messages: [coordinatorMessage] }))
      return
    }
    if (body?.action === 'read_inbox') {
      response.end(JSON.stringify({ messages: coordinatorMessage ? [coordinatorMessage] : [], nextCursor: coordinatorMessage?.id ?? null }))
      return
    }
    if (body?.action === 'wait') {
      response.end(JSON.stringify({ changed: true, timedOut: false, cursor: 'event-1', snapshot, inbox: { messages: [], nextCursor: null } }))
      return
    }
    if (body?.action === 'complete_task') {
      coordinatorTask = { ...coordinatorTask, status: 'completed' }
      response.end(JSON.stringify({ accepted: true, snapshot: { ...snapshot, tasks: [coordinatorTask] } }))
      return
    }
    response.end(JSON.stringify(snapshot))
    return
  }
  response.statusCode = 404
  response.end(JSON.stringify({ error: 'not found' }))
})

daemon.listen(0, '127.0.0.1')
await once(daemon, 'listening')
const address = daemon.address()
if (!address || typeof address === 'string') throw new Error('Smoke daemon did not bind a TCP port')

const launcher = fileURLToPath(new URL('../bin/brumby.mjs', import.meta.url))
const identityDir = await mkdtemp(path.join(tmpdir(), 'brumby-mcp-smoke-'))
const leadIdentityFile = path.join(identityDir, 'lead.json')
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [launcher, 'mcp', '--attach', String(address.port)],
  stderr: 'pipe',
  env: {
    ...process.env,
    BRUMBY_COORD_IDENTITY_FILE: leadIdentityFile,
    BRUMBY_COORD_TRANSPORT: 'http',
  },
})
const roleCatalogUpdates = []
const client = new Client(
  { name: 'brumby-mcp-smoke', version: '1.0.0' },
  {
    capabilities: {
      extensions: {
        'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] },
        'io.modelcontextprotocol/skills': {},
      },
    },
    listChanged: {
      tools: {
        autoRefresh: true,
        debounceMs: 0,
        onChanged: (error, items) => {
          if (!error && items) roleCatalogUpdates.push(items.map((tool) => tool.name))
        },
      },
    },
    versionNegotiation: { mode: { pin: '2026-07-28' } },
  },
)

try {
  await client.connect(transport)
  if (client.getProtocolEra() !== 'modern' || client.getNegotiatedProtocolVersion() !== '2026-07-28') {
    throw new Error('Bridge did not negotiate the MCP 2026-07-28 protocol era')
  }
  if (client.getServerVersion()?.websiteUrl !== 'https://github.com/Soopster/brumby') {
    throw new Error('Bridge server identity did not advertise the Brumby repository')
  }
  const extensions = client.getServerCapabilities()?.extensions
  if (!extensions?.['io.modelcontextprotocol/ui'] || !extensions?.['io.modelcontextprotocol/skills'] || !extensions?.['io.modelcontextprotocol/tasks']) {
    throw new Error('Bridge did not advertise the MCP Apps, Skills, and Tasks extensions through server/discover')
  }
  const instructions = client.getInstructions() ?? ''
  if (!instructions || instructions.length > 1800) {
    throw new Error('Coordinator instructions missing or exceeded the context budget')
  }
  const listed = await client.listTools()
  const actualToolNames = listed.tools.map((tool) => tool.name).sort()
  const expectedToolNames = [...SESSION_MCP_TOOL_NAMES, ...COORDINATOR_MCP_TOOL_NAMES].sort()
  if (JSON.stringify(actualToolNames) !== JSON.stringify(expectedToolNames)) {
    const actual = new Set(actualToolNames)
    const expected = new Set(expectedToolNames)
    const missing = expectedToolNames.filter((name) => !actual.has(name))
    const unexpected = actualToolNames.filter((name) => !expected.has(name))
    throw new Error(`Bridge tool inventory drifted (missing: ${missing.join(',') || 'none'}; unexpected: ${unexpected.join(',') || 'none'})`)
  }
  // The bridge registers each tool by hand while in-process sessions build
  // theirs from the shared contract. An argument the contract has and the
  // bridge lacks is stripped without an error, so the skill can tell an agent
  // to pass it (coord_read_inbox unresolved=true) and the call quietly does
  // something else. Only the receipt's flattened fields differ by design.
  const BRIDGE_ONLY_SHAPES = {
    coord_complete_task: ['needs_decision_json', 'input_tokens', 'output_tokens', 'total_tokens', 'cost_usd', 'duration_ms'],
  }
  for (const spec of COORD_TOOL_SPECS) {
    const tool = listed.tools.find((entry) => entry.name === spec.name)
    if (!tool) throw new Error(`Bridge does not register the contract tool ${spec.name}`)
    // One description per tool: a CLI and an in-app teammate must be told the
    // same thing. Only the receipt differs, because its decision field does.
    if (spec.name !== 'coord_complete_task' && !tool.description?.startsWith(spec.description)) {
      throw new Error(`Bridge tool ${spec.name} describes itself differently from the contract`)
    }
    const properties = tool.inputSchema?.properties ?? {}
    for (const [field, shape] of Object.entries(spec.fields)) {
      if (BRIDGE_ONLY_SHAPES[spec.name]?.includes(field)) continue
      const property = properties[field]
      if (!property) throw new Error(`Bridge tool ${spec.name} drops the contract argument ${field}`)
      if (shape.t === 'string' && shape.max && property.maxLength !== shape.max) {
        throw new Error(`Bridge tool ${spec.name}.${field} allows ${property.maxLength} characters; the contract allows ${shape.max}`)
      }
      const allowed = property.enum ?? property.items?.enum
      if (shape.t === 'enum' && JSON.stringify([...shape.values].sort()) !== JSON.stringify([...(allowed ?? [])].sort())) {
        throw new Error(`Bridge tool ${spec.name}.${field} accepts different values from the contract`)
      }
    }
  }
  const completeTool = listed.tools.find((entry) => entry.name === 'coord_complete_task')
  if (!completeTool) throw new Error('Completion tool missing from bridge')
  const receipt = completeTool.inputSchema.properties.needs_decision.items
  if (JSON.stringify(receipt.required) !== JSON.stringify(['question'])) {
    throw new Error('A receipt decision must require only its question, as the Coordinator does')
  }

  const reloaded = await client.callTool({
    name: 'review_reload',
    arguments: {
      source: 'working',
      view_id: 'view-1',
      request_id: 'review-reload-1',
    },
  })
  if (
    reloaded.structuredContent?.document?.revision !== 'review-rev' ||
    !seen.some(
      (entry) =>
        entry.method === 'POST' &&
        entry.url === '/api/review' &&
        entry.body?.publish?.refresh === true &&
        entry.body?.publish?.viewId === 'view-1' &&
        entry.body?.publish?.surface === 'tui',
    )
  ) {
    throw new Error('Live review reload did not target and refresh the active MCP review view')
  }
  const names = new Set(actualToolNames)
  for (const a2aMethod of ['SendMessage', 'SendStreamingMessage', 'GetTask', 'ListTasks', 'CancelTask']) {
    if (names.has(a2aMethod)) throw new Error(`A2A peer operation leaked into MCP tools: ${a2aMethod}`)
  }
  const statusTool = listed.tools.find((tool) => tool.name === 'coord_status')
  if (statusTool?._meta?.ui?.resourceUri !== 'ui://brumby/coordinator-dashboard.html') {
    throw new Error('coord_status did not advertise its MCP App resource')
  }

  const resources = await client.listResources()
  const resourceUris = new Set(resources.resources.map((resource) => resource.uri))
  for (const uri of [
    'skill://index.json',
    'skill://coordinate-agents/SKILL.md',
    'skill://coordinate-agents/references/protocol-and-hosts.md',
    'skill://coordinate-agents/references/playbooks-and-memory.md',
    'skill://brumby-plugins/SKILL.md',
    'skill://brumby-plugins/references/authoring.md',
    'a2a://brumby/coordinator/agent-card.json',
    'ui://brumby/coordinator-dashboard.html',
  ]) {
    if (!resourceUris.has(uri)) throw new Error(`Bridge resource missing: ${uri}`)
  }
  const skill = await client.readResource({ uri: 'skill://coordinate-agents/SKILL.md' })
  const catalog = new SkillsClient(client)
  assert.equal(catalog.supported, true)
  assert.equal(catalog.directoryRead, true)
  const listedSkills = await catalog.list()
  assert.equal(listedSkills.skills.length, 2, 'Only the two bundled skills are published')
  assert.equal(listedSkills.cacheScope, 'public')
  const entry = listedSkills.skills.find((entry) => entry.uri === 'skill://coordinate-agents/SKILL.md')
  assert.ok(entry)
  assert.equal(entry.uri, 'skill://coordinate-agents/SKILL.md')
  assert.equal(entry.resources.length, 3)
  assert.deepEqual((await catalog.get(entry.uri)).skill, entry)
  const manifest = await catalog.read(entry)
  assert.equal(manifest.verified, true)
  assert.equal(manifest.text, skill.contents[0].text, 'Native catalog and legacy resource must serve identical bytes')
  const pluginEntry = listedSkills.skills.find((entry) => entry.uri === 'skill://brumby-plugins/SKILL.md')
  assert.ok(pluginEntry)
  const pluginSkill = await catalog.read(pluginEntry)
  assert.equal(pluginSkill.verified, true)
  assert.equal(pluginSkill.text, (await client.readResource({ uri: pluginEntry.uri })).contents[0].text)
  assert.match(pluginSkill.text, /appServices/)
  assert.match(pluginSkill.text, /brumby mods check/)
  assert.match(pluginSkill.text, /brumby app status/)
  const pluginReference = await catalog.read(pluginEntry, 'references/authoring.md')
  assert.equal(pluginReference.verified, true)
  assert.match(pluginReference.text, /appEffects/)
  assert.match(pluginReference.text, /ten-second timeout/)
  assert.match(pluginReference.text, /brumby mods status/)
  assert.equal(pluginReference.text, (await client.readResource({ uri: 'skill://brumby-plugins/references/authoring.md' })).contents[0].text)
  const reference = await catalog.read(entry, 'references/protocol-and-hosts.md')
  assert.equal(reference.verified, true)
  assert.match(reference.text, /MCP discovery and host features/)
  assert.equal((await catalog.readDirectory('skill://coordinate-agents/references')).resources.length, 2)
  await assert.rejects(catalog.read(entry, 'private-notes.md'), (error) => error.reason === 'unlisted')
  if (
    !skill.contents.some(
      (entry) =>
        entry.text?.includes('## Multi-agent startup invariant') &&
        entry.text?.includes('## Shared-checkout guardrails') &&
        entry.text?.includes('## Autonomous coordination loop') &&
        entry.text?.includes('references/protocol-and-hosts.md') &&
        entry.text?.includes('references/playbooks-and-memory.md'),
    )
  ) {
    throw new Error('Coordinator skill resource did not expose the canonical Brumby workflow')
  }
  const skillText = skill.contents.map((entry) => entry.text ?? '').join('\n')
  if (skillText.split(/\s+/).length > 1700) throw new Error('Coordinator skill exceeded its hot-path word budget')
  const protocolReference = await client.readResource({ uri: 'skill://coordinate-agents/references/protocol-and-hosts.md' })
  if (
    !protocolReference.contents.some(
      (entry) =>
        entry.text?.includes('## MCP discovery and host features') &&
        entry.text?.includes('## A2A and MCP boundary') &&
        entry.text?.includes('structuredContent') &&
        entry.text?.includes('ui://brumby/coordinator-dashboard.html') &&
        entry.text?.includes('tasks/get'),
    )
  ) {
    throw new Error('Coordinator protocol reference did not expose the canonical MCP host workflow')
  }
  const playbookReference = await client.readResource({ uri: 'skill://coordinate-agents/references/playbooks-and-memory.md' })
  if (
    !playbookReference.contents.some(
      (entry) => entry.text?.includes('coord_save_playbook') && entry.text?.includes('coord_remember') && entry.text?.includes('coord_save_role'),
    )
  ) {
    throw new Error('Coordinator playbook reference did not expose the canonical reusable-workflow guidance')
  }
  const a2aCard = await client.readResource({ uri: 'a2a://brumby/coordinator/agent-card.json' })
  const a2aCardPayload = JSON.parse(a2aCard.contents.find((entry) => entry.mimeType === 'application/json')?.text ?? '{}')
  if (a2aCardPayload.supportedInterfaces?.[0]?.protocolVersion !== '1.0' || a2aCardPayload.skills?.[0]?.id !== 'submit-coordinator-task') {
    throw new Error('MCP A2A Agent Card resource did not proxy live peer-agent discovery')
  }
  const app = await client.readResource({ uri: 'ui://brumby/coordinator-dashboard.html' })
  if (!app.contents.some((entry) => entry.mimeType === 'text/html;profile=mcp-app' && entry.text?.includes('ui/initialize'))) {
    throw new Error('Coordinator MCP App resource was not readable as a self-contained view')
  }
  const prompts = await client.listPrompts()
  if (!prompts.prompts.some((prompt) => prompt.name === 'coordinate_agents')) {
    throw new Error('Coordinator workflow prompt was not discoverable')
  }

  const search = await client.callTool({
    name: 'search_sessions',
    arguments: { query: 'matching', current_project_only: true },
  })
  const searchPayload = JSON.parse(search.content?.[0]?.text ?? '{}')
  if (searchPayload.results?.[0]?.session_id !== 'session-1') {
    throw new Error('Search result was not mapped through the bridge')
  }

  const sessions = await client.callTool({
    name: 'list_sessions',
    arguments: { exclude_session_id: 'sender-session' },
  })
  const sessionsPayload = JSON.parse(sessions.content?.[0]?.text ?? '{}')
  if (sessionsPayload.sessions?.[0]?.session_id !== 'recipient-session') {
    throw new Error('Cross-session discovery was not mapped through the MCP bridge')
  }
  const message = await client.callTool({
    name: 'message_session',
    arguments: {
      to: 'recipient-session',
      text: 'Please respond to this handoff',
      from_session_id: 'sender-session',
      from_name: 'Sender',
    },
  })
  const messagePayload = JSON.parse(message.content?.[0]?.text ?? '{}')
  if (messagePayload.delivered !== true || messagePayload.targetSessionId !== 'recipient-session') {
    throw new Error('Cross-session message was not accepted through the MCP bridge')
  }
  if (!seen.some((entry) => entry.url === '/api/agents/message' && entry.body?.to === 'recipient-session' && entry.body?.fromSessionId === 'sender-session')) {
    throw new Error('MCP bridge did not send the cross-session message with exact session identities')
  }

  const transcript = await client.callTool({
    name: 'get_session_transcript',
    arguments: { session_id: 'session-1', provider: 'claude', limit: 1 },
  })
  const transcriptPayload = JSON.parse(transcript.content?.[0]?.text ?? '{}')
  if (transcriptPayload.messages?.[0]?.message?.content !== 'matching text') {
    throw new Error('Transcript messages were not mapped through the bridge')
  }
  if (transcriptPayload.has_more !== true || transcriptPayload.next_offset !== 1) {
    throw new Error('Transcript pagination metadata was not mapped through the bridge')
  }
  if (!seen.some((entry) => entry.method === 'GET' && entry.url === '/api/sessions/session-1/messages?offset=0&limit=1&provider=claude')) {
    throw new Error('Bridge did not request the selected provider transcript')
  }

  const bookmark = await client.callTool({
    name: 'set_bookmark',
    arguments: { session_id: 'session-1', message_uuid: 'message-1', provider: 'claude' },
  })
  const bookmarkPayload = JSON.parse(bookmark.content?.[0]?.text ?? '{}')
  if (bookmarkPayload.bookmarked !== true) throw new Error('Bookmark mutation did not round-trip')

  const attention = await client.callTool({
    name: 'post_attention',
    arguments: { session_id: 'session-1', title: 'Review this', detail: 'Bridge smoke' },
  })
  const attentionPayload = JSON.parse(attention.content?.[0]?.text ?? '{}')
  if (attentionPayload.id !== 'attention-1') throw new Error('Attention mutation did not round-trip')

  if (!seen.some((entry) => entry.method === 'POST' && entry.url === '/api/sessions/running')) {
    throw new Error('Bridge did not post attention to the Brumby daemon')
  }

  const created = await client.callTool({
    name: 'coord_create_run',
    arguments: {
      prompt: 'ship together',
      name: 'codex-cli',
      provider: 'codex',
      cwd: '/tmp/codex',
      autonomy: 'medium',
      require_review: true,
      budget: { maxTokens: 12000, maxDurationMinutes: 10 },
      acceptance_contract: {
        goal: 'Ship the bridge',
        userVisibleAcceptance: ['CLI receipt is visible'],
        verificationCommands: ['npm run smoke'],
        escalationTriggers: ['model drift'],
      },
    },
  })
  const createdPayload = JSON.parse(created.content?.[0]?.text ?? '{}')
  if (createdPayload.participant?.agentId !== 'external-codex') throw new Error('Codex CLI did not bind as Coordinator lead')
  if (createdPayload.participant?.negotiatedProtocolVersion !== 2) throw new Error('Coordinator protocol version was not negotiated')
  if (createdPayload.participant?.token) throw new Error('Coordinator capability leaked through MCP output')
  if (createdPayload.snapshot?.events?.length || createdPayload.snapshot?.messages?.length) {
    throw new Error('Coordinator create echoed historical events or messages into the initial MCP result')
  }
  const savedLeadIdentity = JSON.parse(await readFile(leadIdentityFile, 'utf8'))
  if (savedLeadIdentity.token !== 'token-codex') throw new Error('Coordinator capability was not persisted')
  if ((await stat(leadIdentityFile)).mode & 0o077) throw new Error('Coordinator identity file is not mode 0600')
  const createRequest = seen.find((entry) => entry.url === '/api/agent-protocol/external' && entry.body?.action === 'create_run')
  if (createRequest?.body?.client?.protocolVersion !== 2 || !Array.isArray(createRequest?.body?.capabilities?.tools)) {
    throw new Error('MCP bridge did not advertise its protocol version and capabilities')
  }
  if (
    createRequest?.body?.autonomy !== 'medium' ||
    createRequest?.body?.requireReview !== true ||
    createRequest?.body?.budget?.maxTokens !== 12000 ||
    createRequest?.body?.acceptanceContract?.goal !== 'Ship the bridge'
  ) {
    throw new Error('Coordinator run policy did not cross the MCP bridge')
  }
  await client.callTool({ name: 'coord_inspect_recovery', arguments: { agent: 'reviewer' } })
  await client.callTool({
    name: 'coord_acknowledge_execution',
    arguments: { agent_id: 'agent-1', expected_task_id: 'task-old', expected_created_at: '2026-10-13T00:00:00Z', request_id: 'ack-reservation' },
  })
  await client.callTool({
    name: 'coord_resume_agent',
    arguments: {
      agent_id: 'agent-1',
      expected_task_id: 'task-pending',
      expected_session_id: 'native-saved',
      expected_claim_generation: 4,
      request_id: 'resume-inspected',
    },
  })
  const recoveryResume = seen.find((entry) => entry.body?.action === 'resume_agent')?.body
  if (
    recoveryResume?.targetAgentId !== 'agent-1' ||
    recoveryResume?.expectedTaskId !== 'task-pending' ||
    recoveryResume?.expectedSessionId !== 'native-saved' ||
    recoveryResume?.expectedClaimGeneration !== 4 ||
    recoveryResume?.requestId !== 'resume-inspected'
  ) {
    throw new Error('MCP resume tool lost its inspected claim or replay key')
  }
  await client.callTool({ name: 'coord_read_task', arguments: { task_id: 'old-task' } })
  await client.callTool({ name: 'coord_list_tasks', arguments: { cursor: 'task-page', limit: 7, status: 'completed' } })
  await client.callTool({
    name: 'coord_cancel_task',
    arguments: { task_id: 'old-task', expected_revision: 'inspected-revision', reason: 'Obsolete work', request_id: 'cancel-inspected' },
  })
  await client.callTool({ name: 'coord_inspect_operation', arguments: { tool_name: 'coord_delegate', operation_request_id: 'lost-delegation' } })
  const operationRead = seen.find((entry) => entry.body?.action === 'inspect_operation')?.body
  if (operationRead?.toolName !== 'coord_delegate' || operationRead?.operationRequestId !== 'lost-delegation' || operationRead?.runId !== 'run-1') {
    throw new Error('MCP operation inspection lost original tool/key or participant scope')
  }
  await client.callTool({ name: 'coord_read_result', arguments: { task_id: 'completed-result', destination: 'dependencies' } })
  await client.callTool({
    name: 'coord_integrate_result',
    arguments: { task_id: 'completed-result', destination: 'dependencies', review_token: 'source-and-target-pin', request_id: 'integrate-reviewed' },
  })
  await client.callTool({
    name: 'coord_read_result_diff',
    arguments: { task_id: 'completed-result', destination: 'dependencies', review_token: 'source-and-target-pin', file: 'file.txt', offset: 100, limit: 500 },
  })
  const diffRead = seen.find((entry) => entry.body?.action === 'read_result_diff')?.body
  if (
    diffRead?.destination !== 'dependencies' ||
    diffRead?.file !== 'file.txt' ||
    diffRead?.offset !== 100 ||
    diffRead?.limit !== 500 ||
    diffRead?.reviewToken !== 'source-and-target-pin'
  )
    throw new Error('MCP result diff lost destination/page/filter/revision arguments')
  const resultRead = seen.find((entry) => entry.body?.action === 'read_result')?.body
  const resultApply = seen.find((entry) => entry.body?.action === 'integrate_result')?.body
  if (
    resultRead?.taskId !== 'completed-result' ||
    resultRead?.runId !== 'run-1' ||
    resultRead?.destination !== 'dependencies' ||
    resultApply?.destination !== 'dependencies' ||
    resultApply?.reviewToken !== 'source-and-target-pin' ||
    resultApply?.requestId !== 'integrate-reviewed'
  ) {
    throw new Error('MCP result tools lost destination, task scope, review pin or replay key')
  }
  await client.callTool({ name: 'coord_status', arguments: { view: 'actionable' } })
  if (!seen.some((entry) => entry.body?.action === 'status' && entry.body?.view === 'actionable')) throw new Error('MCP status lost the actionable view')
  await client.callTool({ name: 'coord_query_context', arguments: { event_id: 'event-evidence', detail_chars: 0 } })
  const contextRead = seen.find((entry) => entry.body?.action === 'query_context')?.body
  if (contextRead?.eventId !== 'event-evidence' || contextRead?.detailChars !== 0 || contextRead?.runId !== 'run-1') {
    throw new Error('MCP query lost the exact event, summary cap or participant scope')
  }
  const taskRead = seen.find((entry) => entry.body?.action === 'read_task')?.body
  const taskList = seen.find((entry) => entry.body?.action === 'list_tasks')?.body
  const taskCancel = seen.find((entry) => entry.body?.action === 'cancel_task')?.body
  if (
    taskRead?.taskId !== 'old-task' ||
    taskRead?.runId !== 'run-1' ||
    taskList?.cursor !== 'task-page' ||
    taskList?.limit !== 7 ||
    taskList?.status !== 'completed' ||
    taskCancel?.expectedRevision !== 'inspected-revision' ||
    taskCancel?.reason !== 'Obsolete work' ||
    taskCancel?.requestId !== 'cancel-inspected'
  ) {
    throw new Error('MCP task tools lost bound scope, cursor, revision or replay key')
  }
  const recoveryRead = seen.find((entry) => entry.body?.action === 'inspect_recovery')?.body
  const recoveryAck = seen.find((entry) => entry.body?.action === 'acknowledge_execution')?.body
  if (
    recoveryRead?.agent !== 'reviewer' ||
    recoveryRead?.runId !== 'run-1' ||
    recoveryAck?.targetAgentId !== 'agent-1' ||
    recoveryAck?.expectedTaskId !== 'task-old' ||
    recoveryAck?.expectedCreatedAt !== '2026-10-13T00:00:00Z' ||
    recoveryAck?.requestId !== 'ack-reservation'
  ) {
    throw new Error('MCP recovery tools lost identity, reservation pin or replay key')
  }

  const runs = await client.callTool({ name: 'coord_list_runs', arguments: { limit: 5 } })
  const runsPayload = JSON.parse(runs.content?.[0]?.text ?? '{}')
  if (runsPayload.runs?.[0]?.id !== 'run-1') throw new Error('Legacy Coordinator run discovery did not round-trip')

  const waited = await client.callTool({ name: 'coord_wait', arguments: { timeout_ms: 0 } })
  const waitedPayload = JSON.parse(waited.content?.[0]?.text ?? '{}')
  if (waited.structuredContent?.cursor !== waitedPayload.cursor) {
    throw new Error('Coordinator result did not provide structuredContent alongside its text fallback')
  }
  if (waitedPayload.cursor !== 'event-1') throw new Error('Coordinator wait cursor did not round-trip')
  if ('snapshot' in waitedPayload) throw new Error('Coordinator wait leaked the full board snapshot into the MCP result')

  const teammateIdentityFile = path.join(identityDir, 'teammate.json')
  const teammateProjectDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'mcp-teammate-project-')))
  // The host is OpenCode as far as the process tree can tell (node under that
  // name), so the nearest agent above the bridge is not Claude Code even though
  // this smoke may itself run under it.
  const fakeOpenCode = path.join(teammateProjectDir, 'opencode')
  symlinkSync(process.execPath, fakeOpenCode)
  const secondTransport = new StdioClientTransport({
    command: fakeOpenCode,
    args: [launcher, 'mcp', '--attach', String(address.port)],
    stderr: 'pipe',
    // Started by a non-Claude host from its own project, carrying a
    // CLAUDE_PROJECT_DIR inherited from a Claude Code shell: the project is
    // where the host started it, not the inherited one.
    cwd: teammateProjectDir,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: '/tmp/not-this-project',
      BRUMBY_COORD_IDENTITY_FILE: teammateIdentityFile,
      BRUMBY_COORD_TRANSPORT: 'http',
    },
  })
  const secondClient = new Client({ name: 'brumby-mcp-smoke-claude', version: '1.0.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } })
  try {
    await secondClient.connect(secondTransport)
    const joined = await secondClient.callTool({
      name: 'coord_join_run',
      // No provider: the bridge must take it from the client's own name.
      arguments: { run_id: 'run-1', name: 'claude-cli' },
    })
    if (seen.findLast((entry) => entry.body?.action === 'join_run')?.body?.cwd !== teammateProjectDir) {
      throw new Error(`An inherited CLAUDE_PROJECT_DIR overrode the host's project: ${seen.findLast((entry) => entry.body?.action === 'join_run')?.body?.cwd}`)
    }
    if (seen.findLast((entry) => entry.body?.action === 'join_run')?.body?.provider !== 'claude') {
      throw new Error(
        `Bridge did not infer the caller's provider from the MCP client name: ${JSON.stringify(seen.findLast((entry) => entry.body?.action === 'join_run')?.body)}`,
      )
    }
    const joinedPayload = JSON.parse(joined.content?.[0]?.text ?? '{}')
    if (joinedPayload.participant?.agentId !== 'external-claude') throw new Error('Claude CLI did not bind as Coordinator teammate')
    const workerCatalog = (await secondClient.listTools()).tools.map((tool) => tool.name)
    if (workerCatalog.includes('coord_delegate') || workerCatalog.includes('coord_read_result_diff') || !workerCatalog.includes('coord_create_task'))
      throw new Error('MCP teammate discovery did not retain execution/discovered work and hide lead tools')

    for (const [action, args] of [
      ['review_phase', { phase: 'build', approved: true }],
      ['review_run', { approved: true, summary: 'Reviewed' }],
      ['resolve_decision', { task_id: 'task-1', decision_id: 'choice-1', answer: 'Proceed' }],
      ['promote_learning', { candidate_id: 'learning-1', target: 'project_memory' }],
    ]) {
      const result = await client.callTool({ name: `coord_${action}`, arguments: args })
      if (result.isError) throw new Error(`Bridge rejected ${action} schema`)
      const request = seen.findLast((entry) => entry.body?.action === action)
      if (!request?.body?.requestId?.startsWith('mcp-')) throw new Error(`${action} omitted its automatic replay key`)
    }

    const createdReceipt = await client.callTool({
      name: 'coord_create_task',
      arguments: {
        title: 'Implement bridge',
        detail: 'Add the shared workflow',
        paths: ['lib/bridge.ts'],
        seat: 'executor',
        requested_provider: 'claude',
        requested_model: 'claude-opus-4-1',
        requested_effort: 'high',
        verify_commands: ['npm run smoke'],
      },
    })
    const createdReceiptPayload = JSON.parse(createdReceipt.content?.[0]?.text ?? '{}')
    if (
      createdReceiptPayload.task?.prompt !== undefined ||
      createdReceiptPayload.task?.claudeAgentPolicy !== undefined ||
      createdReceiptPayload.taskDetailTool !== 'coord_read_task'
    )
      throw new Error('MCP assignment echoed authored context or private dispatch policy')
    const generatedIdempotencyKey = seen.find((entry) => entry.url === '/api/agent-protocol/external' && entry.body?.action === 'create_task')?.body?.requestId
    if (typeof generatedIdempotencyKey !== 'string' || !generatedIdempotencyKey.startsWith('mcp-')) {
      throw new Error('MCP bridge did not supply an idempotency key for an omitted mutation request_id')
    }
    const createTaskRequest = seen.find((entry) => entry.url === '/api/agent-protocol/external' && entry.body?.action === 'create_task')
    if (
      createTaskRequest?.body?.seat !== 'executor' ||
      createTaskRequest?.body?.requestedModel !== 'claude-opus-4-1' ||
      createTaskRequest?.body?.verifyCommands?.[0] !== 'npm run smoke'
    ) {
      throw new Error('Coordinator seat, model provenance, or verification policy did not cross the MCP bridge')
    }
    const claimed = await secondClient.callTool({ name: 'coord_claim_task', arguments: { task_id: 'task-1' } })
    const claimedPayload = JSON.parse(claimed.content?.[0]?.text ?? '{}')
    if (claimedPayload.task?.prompt !== 'Add the shared workflow') throw new Error('Compact creator receipt removed claimer context')
    if (claimedPayload.task?.ownerAgentId !== 'external-claude') throw new Error('External teammate did not claim the shared task')

    const detailedFinding = 'ranked hotspot evidence\n'.repeat(500)
    if (detailedFinding.length <= 8000) throw new Error('Detailed finding smoke did not exceed the former schema limit')
    await secondClient.callTool({
      name: 'coord_publish_finding',
      arguments: {
        kind: 'finding',
        task_id: 'task-1',
        summary: 'Heap-profiler audit',
        detail: detailedFinding,
      },
    })
    const findingRequest = seen.find(
      (entry) => entry.url === '/api/agent-protocol/external' && entry.body?.action === 'finding' && entry.body?.summary === 'Heap-profiler audit',
    )
    if (findingRequest?.body?.detail !== detailedFinding) {
      throw new Error('Detailed Coordinator finding did not cross the MCP bridge unchanged')
    }

    await client.callTool({
      name: 'coord_send_message',
      arguments: {
        to: 'claude-cli',
        message: 'Please finish task-1',
        kind: 'review_request',
        priority: 'urgent',
        reply_required: true,
        correlation_id: 'review-task-1',
      },
    })
    const typedMessageRequest = seen.find(
      (entry) => entry.url === '/api/agent-protocol/external' && entry.body?.action === 'send_message' && entry.body?.correlationId === 'review-task-1',
    )
    if (
      typedMessageRequest?.body?.kind !== 'review_request' ||
      typedMessageRequest?.body?.priority !== 'urgent' ||
      typedMessageRequest?.body?.replyRequired !== true
    ) {
      throw new Error('Typed Coordinator mailbox fields did not cross the MCP bridge')
    }
    const inbox = await secondClient.callTool({ name: 'coord_read_inbox', arguments: { request_id: 'inbox-first-read' } })
    await secondClient.callTool({ name: 'coord_read_inbox', arguments: { request_id: 'inbox-first-read' } })
    const inboxRequests = seen.filter((entry) => entry.body?.action === 'read_inbox')
    if (inboxRequests.length !== 2 || inboxRequests.some((entry) => entry.body.requestId !== 'inbox-first-read')) {
      throw new Error('Acknowledging inbox retries did not preserve the caller idempotency key')
    }
    await secondClient.callTool({ name: 'coord_read_inbox', arguments: { unresolved: true } })
    if (seen.findLast((entry) => entry.body?.action === 'read_inbox')?.body?.unresolved !== true) {
      throw new Error('coord_read_inbox dropped unresolved, so recovering unanswered mail acknowledged the inbox instead')
    }
    await secondClient.callTool({ name: 'coord_wait', arguments: { agent: 'lead', until: ['idle', 'blocked'], timeout_ms: 0 } })
    const targetedWait = seen.findLast((entry) => entry.body?.action === 'wait')?.body
    if (targetedWait?.agent !== 'lead' || targetedWait?.until?.join() !== 'idle,blocked') {
      throw new Error('coord_wait dropped its teammate filter and would wake on every board change')
    }
    const inboxPayload = JSON.parse(inbox.content?.[0]?.text ?? '{}')
    if (inboxPayload.messages?.[0]?.body !== 'Please finish task-1') throw new Error('Coordinator mailbox did not cross CLI processes')

    const completed = await secondClient.callTool({
      name: 'coord_complete_task',
      arguments: {
        task_id: 'task-1',
        summary: 'Bridge implemented',
        actual_model: 'claude-opus-4-1',
        usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150, durationMs: 1200 },
        files_changed: ['lib/bridge.ts'],
        commands_run: ['npm run smoke'],
        needs_decision: [{ id: 'decision-1', question: 'Ship now?', options: ['yes'], assumed: 'yes', impactIfWrong: 'Delayed release', status: 'open' }],
      },
    })
    const completedPayload = JSON.parse(completed.content?.[0]?.text ?? '{}')
    if (completedPayload.accepted !== true) throw new Error('External teammate completion did not round-trip')
    const completionRequest = seen.find((entry) => entry.url === '/api/agent-protocol/external' && entry.body?.action === 'complete_task')
    if (
      completionRequest?.body?.actualModel !== 'claude-opus-4-1' ||
      completionRequest?.body?.usage?.totalTokens !== 150 ||
      completionRequest?.body?.needsDecision?.[0]?.id !== 'decision-1'
    ) {
      throw new Error('Coordinator task receipt did not cross the MCP bridge')
    }

    if (
      !seen.some(
        (entry) =>
          entry.url === '/api/agent-protocol/external' &&
          entry.body?.action === 'claim_task' &&
          entry.body?.agentId === 'external-claude' &&
          entry.body?.token === 'token-claude',
      )
    ) {
      throw new Error('Coordinator capability was not bound to the second CLI process')
    }
  } finally {
    await secondClient.close().catch(() => {})
  }

  const beforeRoleUpdate = roleCatalogUpdates.length
  await client.callTool({ name: 'coord_resume', arguments: { run_id: 'run-1', agent_id: 'external-claude', token: 'token-claude' } })
  for (let i = 0; i < 100 && roleCatalogUpdates.length === beforeRoleUpdate; i++) await new Promise((resolve) => setTimeout(resolve, 10))
  if (roleCatalogUpdates.length !== beforeRoleUpdate + 1 || roleCatalogUpdates.at(-1).includes('coord_delegate'))
    throw new Error('Verified teammate rebind did not publish exactly one smaller catalog invalidation')
  await client.callTool({ name: 'coord_resume', arguments: { run_id: 'run-1', agent_id: 'external-codex', token: 'token-codex' } })
  if (!(await client.listTools()).tools.some((tool) => tool.name === 'coord_delegate')) throw new Error('Lead rebind did not restore delegation tools')

  const delegated = await client.callTool({
    name: 'coord_delegate',
    arguments: {
      to: 'reviewer',
      title: 'Review revision',
      detail: 'Reuse your prior review context.',
      requested_provider: 'codex',
      requested_model: 'custom-review-model',
      requested_effort: 'high',
      wait_ms: 1,
      request_id: 'delegate-review',
    },
  })
  if (delegated.isError) throw new Error('MCP bridge rejected direct delegation')
  const delegationRequest = seen.findLast((entry) => entry.body?.requestId === 'delegate-review')
  if (
    delegationRequest?.body?.action !== 'create_task' ||
    delegationRequest?.body?.assignTo !== 'reviewer' ||
    delegationRequest?.body?.targetRole !== 'teammate'
  )
    throw new Error('Delegation lost target or replay identity across MCP')
  if (
    delegationRequest.body.requestedProvider !== 'codex' ||
    delegationRequest.body.requestedModel !== 'custom-review-model' ||
    delegationRequest.body.requestedEffort !== 'high' ||
    delegationRequest.body.waitMs !== 1
  )
    throw new Error('Delegation lost provider/model/effort or bounded wait across MCP')
  await client.callTool({
    name: 'coord_delegate',
    arguments: { name: 'named-reviewer', title: 'Named review', detail: 'Use the named teammate', request_id: 'delegate-named-review' },
  })
  if (seen.findLast((entry) => entry.body?.requestId === 'delegate-named-review')?.body?.teammateName !== 'named-reviewer')
    throw new Error('MCP delegation lost the teammate name')

  await client.callTool({ name: 'coord_review_phase', arguments: { phase: 'implementation', approved: true, summary: 'Receipts reviewed' } })
  await client.callTool({ name: 'coord_review_run', arguments: { approved: true, summary: 'Intent and scope reviewed' } })
  await client.callTool({ name: 'coord_resolve_decision', arguments: { task_id: 'task-1', decision_id: 'decision-1', answer: 'yes' } })
  await client.callTool({ name: 'coord_promote_learning', arguments: { candidate_id: 'learning-1', target: 'playbook' } })
  await client.callTool({ name: 'coord_spawn_teammate', arguments: { provider: 'claude' } })
  for (const action of ['review_phase', 'review_run', 'resolve_decision', 'promote_learning', 'spawn_teammate']) {
    if (!seen.some((entry) => entry.url === '/api/agent-protocol/external' && entry.body?.action === action)) {
      throw new Error(`Coordinator ${action} did not cross the MCP bridge`)
    }
  }

  // A CLI that restarts comes back unbound. It knows its run and agent ids
  // (they are in its transcript) but not its token, and it is told not to open
  // credential files — so the bridge has to be able to find the credential.
  const { BRUMBY_COORD_IDENTITY_FILE: _file, BRUMBY_COORD_RUN_ID: _run, BRUMBY_COORD_AGENT_ID: _agent, BRUMBY_COORD_TOKEN: _token, ...unboundEnv } = process.env
  const restartedTransport = new StdioClientTransport({
    command: process.execPath,
    args: [launcher, 'mcp', '--attach', String(address.port)],
    stderr: 'pipe',
    env: { ...unboundEnv, BRUMBY_COORD_TRANSPORT: 'http' },
  })
  const restartedClient = new Client({ name: 'brumby-mcp-restarted', version: '1.0.0' })
  try {
    await restartedClient.connect(restartedTransport)
    const unbound = await restartedClient.callTool({ name: 'coord_status', arguments: {} })
    if (!unbound.isError || !/coord_join_run|coord_resume/.test(unbound.content?.[0]?.text ?? '')) {
      throw new Error('An unbound bridge did not say how to bind')
    }
    const wrong = await restartedClient.callTool({
      name: 'coord_resume',
      arguments: {
        run_id: 'run-1',
        agent_id: 'someone-else',
        identity_file: path.join(identityDir, 'teammate.json'),
      },
    })
    if (!wrong.isError || !/do not join again/.test(wrong.content?.[0]?.text ?? '')) {
      throw new Error('coord_resume accepted a credential saved for a different participant')
    }
    const resumed = await restartedClient.callTool({
      name: 'coord_resume',
      arguments: {
        run_id: 'run-1',
        agent_id: 'external-claude',
        identity_file: path.join(identityDir, 'teammate.json'),
      },
    })
    if (resumed.isError) throw new Error(`coord_resume could not rebind from the saved credential: ${resumed.content?.[0]?.text}`)
    const resumeRequest = seen.findLast((entry) => entry.body?.action === 'resume')?.body
    if (resumeRequest?.agentId !== 'external-claude' || resumeRequest?.token !== 'token-claude') {
      throw new Error('coord_resume did not present the saved credential')
    }
    if (JSON.stringify(resumed).includes('token-claude')) throw new Error('coord_resume put the capability token in the tool result')
    const after = await restartedClient.callTool({ name: 'coord_status', arguments: {} })
    if (after.isError) throw new Error('The bridge was still unbound after coord_resume')
  } finally {
    await restartedClient.close().catch(() => {})
  }

  const legacyTransport = new StdioClientTransport({
    command: process.execPath,
    args: [launcher, 'mcp', '--attach', String(address.port)],
    stderr: 'pipe',
    env: {
      ...process.env,
      BRUMBY_COORD_IDENTITY_FILE: path.join(identityDir, 'legacy.json'),
      BRUMBY_COORD_TRANSPORT: 'http',
    },
  })
  const legacyClient = new Client({ name: 'brumby-mcp-legacy-smoke', version: '1.0.0' })
  try {
    await legacyClient.connect(legacyTransport)
    if (legacyClient.getProtocolEra() !== 'legacy') throw new Error('Bridge did not preserve legacy MCP clients')
    const legacyIndex = await legacyClient.readResource({ uri: 'skill://index.json' })
    assert.equal(JSON.parse(legacyIndex.contents[0].text)[0].url, 'skill://coordinate-agents/SKILL.md')
    assert.ok(JSON.parse(legacyIndex.contents[0].text).some((entry) => entry.url === 'skill://brumby-plugins/SKILL.md'))
    assert.equal((await legacyClient.readResource({ uri: 'skill://brumby-plugins/SKILL.md' })).contents[0].text, pluginSkill.text)
    const legacySkill = await legacyClient.readResource({ uri: 'skill://coordinate-agents/SKILL.md' })
    assert.equal(legacySkill.contents[0].text, manifest.text, 'Clients without native skill methods keep the resource fallback')
    const legacyTools = await legacyClient.listTools()
    if (!legacyTools.tools.some((tool) => tool.name === 'coord_status')) {
      throw new Error('Legacy MCP client could not discover Coordinator tools')
    }
  } finally {
    await legacyClient.close().catch(() => {})
  }
} finally {
  await client.close().catch(() => {})
  daemon.close()
}

console.log('CLI MCP bridge smoke passed')
