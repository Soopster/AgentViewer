import type { StartProtocolRunParams, StartProtocolRunResult } from '../agentProtocol'

export type HerdrTarget = { endpoint: string; pane: string; terminal: string }
export type HerdrSession = { endpoint: string; name: string; running: boolean }
export type HerdrState = 'blocked' | 'done' | 'working' | 'idle' | 'unknown'
export type HerdrAgent = HerdrTarget & {
  workspace: string
  title: string
  kind?: string
  cwd?: string
  state: HerdrState
  session?: { kind: string; agent: string; value: string }
}
export type HerdrProvider = 'codex' | 'claude' | 'opencode'
export type HerdrConversation = {
  provider: HerdrProvider
  providerInstanceId: string
  sessionId: string
  instanceLabel: string
  runId?: string
  launchPending?: boolean
}
export type HerdrDetail = { cwd?: string; conversations: HerdrConversation[]; conversationError?: string }
export type HerdrLaunch = { target: HerdrTarget; conversation: HerdrConversation; requestId: string; params: StartProtocolRunParams }
export type HerdrService = {
  sessions: (signal?: AbortSignal) => Promise<HerdrSession[]>
  agents: (endpoint: string, signal?: AbortSignal) => Promise<HerdrAgent[]>
  repository: (target: HerdrTarget, signal?: AbortSignal) => Promise<string | undefined>
  detail: (target: HerdrTarget, signal?: AbortSignal) => Promise<HerdrDetail>
  preview: (target: HerdrTarget, signal?: AbortSignal) => Promise<string>
  focus: (target: HerdrTarget) => Promise<void>
  launch: (launch: HerdrLaunch) => Promise<StartProtocolRunResult>
}
export type HerdrIntent = HerdrTarget & { view: 'overview' | 'conversation' | 'team' }

export function targetKey(target: HerdrTarget): string {
  return JSON.stringify([target.endpoint, target.pane, target.terminal])
}

export const herdrStates: readonly HerdrState[] = ['blocked', 'done', 'working', 'idle', 'unknown']

export function filterHerdrAgents(agents: HerdrAgent[], query: string, state: HerdrState | '') {
  const search = query.trim().toLowerCase()
  return agents
    .filter(
      (agent) =>
        (!state || agent.state === state) &&
        (!search || [agent.title, agent.workspace, agent.kind, agent.cwd].some((value) => value?.toLowerCase().includes(search))),
    )
    .sort((a, b) => herdrStates.indexOf(a.state) - herdrStates.indexOf(b.state) || a.title.localeCompare(b.title))
}
