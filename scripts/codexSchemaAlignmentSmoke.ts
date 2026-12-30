import type { ClientRequest } from '../lib/codex-schema'
import type { FunctionCallOutputBody } from '../lib/codex-schema'
import { CODEX_INITIALIZE_CAPABILITIES } from '../lib/codexClient'
import { isCodexActiveWriterError, isCodexMissingRolloutError } from '../lib/sessionBackend'
import type { BrowserUseRequirements, FeedbackRequirements, Thread, ThreadItem } from '../lib/codex-schema/v2'
import {
  currentCodexModelValue,
  mapCodexThreadToMessages,
  mapCodexThreadToSession,
  mapCodexThreadToSessionInfo,
  normalizeCodexStreamThreadedMessage,
} from '../lib/codexMapper'

const newRequests = [
  {
    method: 'externalAgentConfig/import/recordHistory',
    id: 'record-history',
    params: { providerId: 'codex', itemTypeResults: [] },
  },
  {
    method: 'thread/metadata/update',
    id: 'assign-project',
    params: { threadId: 'thread-1', projectId: 'project-1' },
  },
  {
    method: 'thread/realtime/start',
    id: 'realtime-prefixes',
    params: {
      threadId: 'thread-1',
      outputModality: 'text',
      codexResponseHandoffChannelPrefixes: {
        analysis: ['[ANALYSIS]'],
        commentary: ['[COMMENTARY]'],
        final: ['[FINAL]'],
      },
    },
  },
  {
    method: 'thread/queue/add',
    id: 'queue-for-active-writer',
    params: {
      threadId: 'thread-1',
      input: [{ type: 'text', text: 'Queued prompt', text_elements: [] }],
      clientUserMessageId: 'message-1',
    },
  },
] satisfies ClientRequest[]

if (CODEX_INITIALIZE_CAPABILITIES.experimentalApi !== true) {
  throw new Error('Codex dynamic tools require initialize.capabilities.experimentalApi')
}
if (!isCodexActiveWriterError(new Error('thread thread-1 already has an active writer'))) {
  throw new Error('Codex active-writer conflicts must remain a recoverable session-detail condition')
}
if (!isCodexMissingRolloutError(new Error('thread not found: thread-1'))) {
  throw new Error('Codex turn/start thread-not-found errors must invalidate the resume cache')
}

const generatedRequirementAdditions: {
  browser: BrowserUseRequirements | null
  feedback: FeedbackRequirements | null
} = { browser: null, feedback: null }

const commandItem = {
  type: 'commandExecution',
  id: 'command-1',
  pluginId: 'first-party-plugin',
  scriptPath: 'scripts/check.ts',
  command: 'bun scripts/check.ts',
  cwd: '/workspace',
  processId: 'process-1',
  source: 'agent',
  status: 'completed',
  commandActions: [],
  aggregatedOutput: 'ok',
  exitCode: 0,
  durationMs: 25,
} satisfies ThreadItem

const thread = {
  environments: null,
  model: null,
  reasoningEffort: null,
  originator: null,
  daybreakEnabled: null,
  daybreakProgramPropagationEnrolled: null,
  id: 'thread-1',
  extra: null,
  sessionId: 'session-1',
  forkedFromId: null,
  attachedToThreadId: null,
  parentThreadId: null,
  preview: 'Schema alignment smoke',
  ephemeral: false,
  section: null,
  sectionEnteredAt: null,
  projectId: null,
  historyMode: 'paginated',
  modelProvider: 'openai',
  createdAt: 1_700_000_000,
  updatedAt: 1_700_000_100,
  recencyAt: 1_700_000_100,
  status: { type: 'idle' },
  path: '/tmp/thread-1.jsonl',
  cwd: '/workspace',
  cliVersion: '0.149.0',
  source: 'appServer',
  canAcceptDirectInput: true,
  threadSource: null,
  agentNickname: null,
  agentRole: null,
  gitInfo: null,
  name: 'Schema alignment thread',
  turns: [],
} satisfies Thread

const session = mapCodexThreadToSession(thread, null)
const info = mapCodexThreadToSessionInfo(thread, null, 'gpt-5.6-codex')
// recencyAt is turn start; updates later in the same turn are actual activity.
// Passive reads must avoid resume rather than replacing the activity clock.
for (const [candidate, expected] of [
  [{ ...thread, updatedAt: thread.updatedAt + 600 }, 1_700_000_700_000],
  [{ ...thread, updatedAt: thread.updatedAt + 600, recencyAt: 1_700_000_400 }, 1_700_000_700_000],
  [{ ...thread, recencyAt: null }, 1_700_000_100_000],
  [{ ...thread, recencyAt: 0 }, 1_700_000_100_000],
] as const) {
  if (
    mapCodexThreadToSession(candidate, null).transcriptUpdatedAt !== candidate.updatedAt * 1000 ||
    mapCodexThreadToSessionInfo(candidate, null, null).transcriptUpdatedAt !== candidate.updatedAt * 1000
  ) {
    throw new Error('Codex transcript refresh must track updates independently of displayed activity')
  }
  if (mapCodexThreadToSession(candidate, null).lastModified !== expected || mapCodexThreadToSessionInfo(candidate, null, null).lastModified !== expected) {
    throw new Error('Codex activity must advance with work throughout the turn')
  }
}
if (session.isPinned !== false || info.isPinned !== false) {
  throw new Error('Codex session mapper unexpectedly reported a pin state (isPinned was removed from the app-server protocol)')
}

const guardianSession = mapCodexThreadToSession(
  {
    ...thread,
    id: 'guardian-thread',
    parentThreadId: thread.id,
    source: { subAgent: { other: 'guardian' } },
  },
  null,
)
if (guardianSession.parentSessionId !== undefined) {
  throw new Error('Codex internal Guardian threads must not appear as nested subagent sessions')
}

const spawnedSession = mapCodexThreadToSession(
  {
    ...thread,
    id: 'spawned-thread',
    parentThreadId: null,
    source: {
      subAgent: {
        thread_spawn: {
          parent_thread_id: thread.id,
          depth: 1,
          agent_path: '/root/worker',
          agent_nickname: 'Worker',
          agent_role: 'worker',
        },
      },
    },
  },
  null,
)
if (spawnedSession.parentSessionId !== thread.id) {
  throw new Error('Codex AgentControl thread_spawn sessions must retain their parent session')
}

const modelCatalog = [
  { model: 'gpt-default', isDefault: true },
  { model: 'gpt-session', isDefault: false },
]
if (currentCodexModelValue(modelCatalog, 'gpt-session') !== 'gpt-session') {
  throw new Error('Codex resumed session model must outrank the catalog default')
}
if (currentCodexModelValue(modelCatalog, null) !== 'gpt-default') {
  throw new Error('Codex catalog default must fill model metadata when an active writer prevents resume')
}

const orderedMessages = mapCodexThreadToMessages({
  ...thread,
  turns: [
    {
      rootTurnId: null,
      clientTurnId: null,
      id: '01999999-0000-7000-8000-000000000000',
      items: [
        {
          type: 'userMessage',
          id: '01999999-0001-7000-8000-000000000000',
          clientId: 'client-message-1',
          content: [{ type: 'text', text: 'Prompt first', text_elements: [] }],
        },
        commandItem,
        {
          type: 'agentMessage',
          moderation: null,
          id: 'msg-without-a-sortable-timestamp',
          startedAtMs: 1_700_000_007_000,
          completedAtMs: 1_700_000_009_000,
          text: 'Reply last',
          phase: null,
          memoryCitation: null,
          delivery: null,
          questions: null,
          fileEnvironment: null,
        },
      ],
      itemsView: 'full',
      status: 'completed',
      error: null,
      startedAt: 1_700_000_000,
      completedAt: 1_700_000_010,
      durationMs: 10_000,
    },
  ],
})
if (orderedMessages[0]?.type !== 'user' || orderedMessages.at(-1)?.type !== 'assistant') {
  throw new Error('Codex transcript mapping must preserve the provider-native turn/item sequence')
}
if (orderedMessages.at(-1)?.timestamp !== new Date(1_700_000_007_000).toISOString()) {
  throw new Error('Codex history must prefer the recorded item start over the turn timestamp')
}

const message = normalizeCodexStreamThreadedMessage({
  type: 'codex_item_completed',
  threadId: thread.id,
  turnId: 'turn-1',
  completedAtMs: 1_700_000_100_000,
  item: commandItem,
})
const tool = message?.blocks.find((block) => block.type === 'tool_thread')
if (!tool || tool.type !== 'tool_thread' || tool.toolUse.input.pluginId !== commandItem.pluginId || tool.toolUse.input.scriptPath !== commandItem.scriptPath) {
  throw new Error('Codex command plugin provenance was not preserved by the transcript mapper')
}
const completion = normalizeCodexStreamThreadedMessage({
  type: 'codex_item_completed',
  threadId: thread.id,
  turnId: 'turn-1',
  item: { ...commandItem, completedAtMs: 1_700_000_100_000 },
})
if (completion?.timestamp !== message?.timestamp || !completion?.timestamp) {
  throw new Error('Codex live mapping must accept the completion time on the item')
}

// A user `!command` is the user's shell, not an agent tool: it maps to Claude
// Code's bash-mode rows (command then output, both visible). Its item id is a
// v4 UUID, whose random leading bits once decoded as a timestamp thousands of
// years out and sorted the command after every later message.
const userShellMessages = mapCodexThreadToMessages({
  ...thread,
  turns: [
    {
      rootTurnId: null,
      clientTurnId: null,
      id: '01999999-0000-7000-8000-000000000000',
      items: [
        {
          ...commandItem,
          id: 'c92e2de3-f101-47ad-9b9b-efb6a3e6f98e',
          source: 'userShell',
          command: "/bin/zsh -lc 'echo it'\\''s'",
          aggregatedOutput: "it's\n",
          exitCode: 0,
          status: 'completed',
        },
      ],
      itemsView: 'full',
      status: 'completed',
      error: null,
      startedAt: 1_700_000_000,
      completedAt: 1_700_000_010,
      durationMs: 10_000,
    },
  ],
} as typeof thread)
const [shellInput, shellOutput] = userShellMessages
if (
  userShellMessages.length !== 2 ||
  shellInput?.type !== 'user' ||
  JSON.stringify(shellInput.message) !== JSON.stringify({ role: 'user', content: "<bash-input>echo it's</bash-input>" }) ||
  !JSON.stringify(shellOutput?.message).includes("<bash-stdout>it's</bash-stdout>")
) {
  throw new Error(`Codex user shell must map to bash-mode rows: ${JSON.stringify(userShellMessages.map((entry) => entry.message))}`)
}
if (shellInput.timestamp !== new Date(1_700_000_000_000).toISOString()) {
  throw new Error(`A v4 item id must not be decoded as a timestamp: ${shellInput.timestamp}`)
}

const functionOutputs: FunctionCallOutputBody[] = [
  'Plain function output',
  [
    { type: 'input_text', text: 'Rich function output' },
    { type: 'input_image', file_id: 'file-tool-image' },
    { type: 'input_audio', file_id: 'file-tool-audio' },
  ],
]
for (const output of functionOutputs) {
  const message = normalizeCodexStreamThreadedMessage({
    type: 'codex_item_completed',
    threadId: thread.id,
    turnId: 'function-output-turn',
    item: { type: 'functionCallOutput', id: 'function-output', name: 'read_file', namespace: 'files', output } satisfies ThreadItem,
  })
  const block = message?.blocks.find((block) => block.type === 'tool_thread')
  if (!block || block.type !== 'tool_thread' || block.toolUse.name !== 'read_file' || block.toolUse.input.namespace !== 'files' || !block.result?.content) {
    throw new Error('Codex function-call output must retain its tool name, namespace, and result')
  }
  if (Array.isArray(output) && !JSON.stringify(block.result.content).includes('[audio] file:file-tool-audio')) {
    throw new Error('Codex function output must retain file-ID audio references')
  }
}
const fileImageMessages = mapCodexThreadToMessages({
  ...thread,
  turns: [
    {
      id: 'file-image-turn',
      rootTurnId: null,
      clientTurnId: null,
      itemsView: 'full',
      status: 'completed',
      error: null,
      startedAt: 1_700_000_000,
      completedAt: 1_700_000_010,
      durationMs: 10_000,
      items: [
        {
          type: 'userMessage',
          id: 'file-input',
          clientId: null,
          content: [
            { type: 'image', fileId: 'file-user-image' },
            { type: 'audio', fileId: 'file-user-audio' },
          ],
        },
        {
          type: 'imageGeneration',
          id: 'file-output',
          status: 'completed',
          revisedPrompt: null,
          failure: null,
          generationId: null,
          fileId: 'file-generated-image',
        },
      ],
    },
  ],
})
if (!JSON.stringify(fileImageMessages).includes('[image] file:file-user-image')) {
  throw new Error('Codex file-ID image input must retain the image reference')
}
if (!JSON.stringify(fileImageMessages).includes('[audio] file:file-user-audio') || !JSON.stringify(fileImageMessages).includes('file:file-generated-image')) {
  throw new Error('Codex history must retain file-ID audio input and generated image references')
}

void newRequests
void generatedRequirementAdditions
console.log('Codex schema alignment smoke passed')
