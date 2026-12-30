import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import { isAgentProvider } from '../provider'
import { listProviderInstanceSummaries } from '../providerInstances'
import { readViewSessionInfo } from '../sessionReads'
import { sessionIdentityKey } from '../sessionIdentity'
import { readProtocolCompanionLaunch, readProtocolCompanionRun, startProtocolRun } from '../agentCoordination'
import { createHerdrCli } from './cli'
import type { HerdrAgent, HerdrConversation, HerdrProvider, HerdrService } from './types'

const exec = promisify(execFile)
const providerName = z.enum(['codex', 'claude', 'opencode'])
const endpoint = z.string().regex(/^[a-f0-9]{24}$/)
const target = z.object({
  endpoint,
  pane: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,127}$/),
  terminal: z.string().min(1).max(128),
})
const provider = z.custom<import('../types').AgentProvider>(isAgentProvider)
const instanceId = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/)
const nativeSessionId = z.string().regex(/^[a-zA-Z0-9_-]{1,255}$/)
const source = z.object({
  provider: providerName,
  providerInstanceId: instanceId,
  sessionId: nativeSessionId,
  instanceLabel: z.string().max(255),
  runId: z.string().optional(),
  launchPending: z.boolean().optional(),
})
const workflow = z.object({
  prompt: z.string().max(100_000),
  baseCwd: z.string(),
  provider,
  providerInstanceId: instanceId.optional(),
  teammateProviders: z.array(provider).max(12).optional(),
  maxAgents: z.number().int().min(2).max(6).optional(),
  title: z.string().max(1000).optional(),
  model: z.string().max(255).optional(),
  effort: z.string().max(255).optional(),
  gateCommand: z.string().max(10_000).optional(),
  requirePlanApproval: z.boolean().optional(),
  useWorktrees: z.boolean().optional(),
  requireReview: z.boolean().optional(),
  playbookName: z.string().max(255).optional(),
  playbookArgs: z.unknown().optional(),
  autonomy: z.enum(['low', 'medium', 'high']).optional(),
  acceptanceContract: z
    .object({
      goal: z.string().optional(),
      nonGoals: z.array(z.string()).optional(),
      userVisibleAcceptance: z.array(z.string()).optional(),
      filesLikelyTouched: z.array(z.string()).optional(),
      verificationCommands: z.array(z.string()).optional(),
      manualQa: z.array(z.string()).optional(),
      escalationTriggers: z.array(z.string()).optional(),
    })
    .optional(),
  budget: z
    .object({
      maxTokens: z.number().int().positive().optional(),
      maxCostUsd: z.number().positive().optional(),
      maxDurationMinutes: z.number().positive().optional(),
    })
    .optional(),
})
const launchSchema = z.object({ target, conversation: source, requestId: z.string().uuid(), params: workflow })
export const herdrRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('sessions') }),
  z.object({ action: z.literal('agents'), endpoint }),
  z.object({ action: z.literal('repository'), target }),
  z.object({ action: z.literal('detail'), target }),
  z.object({ action: z.literal('preview'), target }),
  z.object({ action: z.literal('focus'), target }),
  z.object({ action: z.literal('launch'), launch: launchSchema }),
])

async function worktree(cwd: string | undefined, signal?: AbortSignal) {
  if (!cwd || !isAbsolute(cwd)) return undefined
  const env = { ...process.env }
  delete env.GIT_DIR
  delete env.GIT_WORK_TREE
  try {
    const { stdout } = await exec('git', ['rev-parse', '--show-toplevel'], { cwd, env, signal, timeout: 2500, maxBuffer: 8192 })
    return await realpath(stdout.replace(/\r?\n$/, ''))
  } catch {
    signal?.throwIfAborted()
    return undefined
  }
}

function providerIdentity(agent: HerdrAgent): { provider: HerdrProvider; sessionId: string } | null {
  const session = agent.session
  const parsed = providerName.safeParse(session?.agent)
  if (!session || session.kind !== 'id' || !parsed.success || parsed.data !== agent.kind || !nativeSessionId.safeParse(session.value).success) return null
  return { provider: parsed.data, sessionId: session.value }
}

async function resolveConversations(agent: HerdrAgent, signal?: AbortSignal): Promise<HerdrConversation[]> {
  const identity = providerIdentity(agent)
  if (!identity) return []
  const instances = (await listProviderInstanceSummaries()).filter((instance) => instance.provider === identity.provider)
  // Treat failures as unresolved. A failed lookup in one instance cannot prove that another is unique.
  const results = await Promise.all(
    instances.map(async (instance) => {
      signal?.throwIfAborted()
      const info = await readViewSessionInfo(identity.sessionId, identity.provider, instance.id)
      if (info?.sessionId !== identity.sessionId || info.provider !== identity.provider || info.providerInstanceId !== instance.id) return null
      const qualified = { ...identity, providerInstanceId: instance.id }
      return { ...qualified, instanceLabel: instance.displayName, ...(await readProtocolCompanionRun(qualified, sessionIdentityKey(qualified))) }
    }),
  )
  signal?.throwIfAborted()
  return results.filter((result) => result !== null)
}

export function createHerdrService(cli = createHerdrCli()): HerdrService {
  return {
    sessions: cli.sessions,
    agents: cli.agents,
    preview: cli.preview,
    focus: cli.focus,
    async repository(input, signal) {
      return worktree((await cli.resolve(target.parse(input), signal)).cwd, signal)
    },
    async detail(input, signal) {
      const agent = await cli.resolve(target.parse(input), signal)
      const [cwd, result] = await Promise.all([
        worktree(agent.cwd, signal),
        resolveConversations(agent, signal)
          .then((conversations) => ({ conversations }))
          .catch(() => {
            signal?.throwIfAborted()
            return { conversations: [], conversationError: 'Provider history is unavailable. Refresh or check the configured provider instances.' }
          }),
      ])
      return { cwd, ...result }
    },
    async launch(input) {
      const { target, conversation, requestId, params } = launchSchema.parse(input)
      const sourceKey = sessionIdentityKey(conversation)
      const companion = { sourceKey, requestId, fingerprint: createHash('sha256').update(JSON.stringify({ target, params })).digest('hex') }
      const recovered = await readProtocolCompanionLaunch(companion)
      if (recovered) return recovered
      const agent = await cli.resolve(target)
      const [cwd, matches] = await Promise.all([worktree(agent.cwd), resolveConversations(agent)])
      const match = matches.find((candidate) => sessionIdentityKey(candidate) === sourceKey)
      if (!cwd || params.baseCwd !== cwd || !match) throw new Error('The Herdr conversation or worktree changed. Select it again before starting a team.')
      if (match.runId) {
        const retry = await readProtocolCompanionLaunch(companion)
        if (retry) return retry
        throw new Error('This conversation already has a team. Open it from Herdr.')
      }
      return startProtocolRun({ ...params, baseCwd: cwd }, companion)
    },
  }
}
