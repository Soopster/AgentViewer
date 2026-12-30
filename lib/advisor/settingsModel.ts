// The Advisor settings as rows a person can step through, shared by both panels. Browser-safe: types only from config.
import type { AdvisorConfig, AdvisorGitContext, AdvisorModelRef } from './config'

const ALL = 9_007_199_254_740_991
export const ADVISOR_PROVIDER_CHOICES = ['claude', 'codex', 'pi', 'copilot'] as const

export type AdvisorSettingRow = {
  id: string
  label: string
  value: string
  hint: string
  change(config: AdvisorConfig, direction: 1 | -1): Record<string, unknown>
}

const cycle = <T>(options: readonly T[], current: T, direction: 1 | -1): T => {
  const index = Math.max(
    0,
    options.findIndex((option) => option === current),
  )
  return options[(index + direction + options.length) % options.length]!
}
const refName = (ref: AdvisorModelRef | null, none: string) => (ref ? `${ref.provider}${ref.model ? ` (${ref.model})` : ''}` : none)
const refChoices = ['auto', ...ADVISOR_PROVIDER_CHOICES] as const
const refChoice = (ref: AdvisorModelRef | null) => (ref ? ref.provider : 'auto')
const toRef = (choice: string): AdvisorModelRef | null => (choice === 'auto' ? null : { provider: choice })
const flag = (id: keyof AdvisorConfig, label: string, hint: string): AdvisorSettingRow => ({
  id,
  label,
  hint,
  value: '',
  change: (config) => ({ [id]: !config[id] }),
})

export function advisorSettingRows(config: AdvisorConfig): AdvisorSettingRow[] {
  const contexts = [0, 5_000, 15_000, 30_000, ALL] as const
  const calls = [1, 3, 5, 10, null] as const
  const gits: readonly AdvisorGitContext[] = ['none', 'summary', 'patch']
  const flags = [
    flag('redactSecrets', 'Redact secrets', 'Replace credential-shaped values before anything is sent'),
    flag('rulesContext', 'Send CLAUDE.md / AGENTS.md', 'Project rules are sent as untrusted review guidance'),
    flag('disableSameModel', 'Skip same-model advice', 'No consultation when the advisor is the model that is asking'),
    flag('planGate', 'Plan gate', 'Review a plan when the agent proposes it, before it is approved'),
    flag('failureGate', 'Failure gate', 'Consult after three failed tool calls in a row'),
    flag('completionGate', 'Completion gate', 'Consult when the agent says it is finished'),
    flag('loopGate', 'Loop gate', 'Hold a tool call repeated several times in a row (only where the provider asks permission)'),
    flag('blockOnLoop', 'Block repeated loops', 'Hold every repeat, not just the first; off lets a retry through'),
    flag('simpleMode', 'Simple mode', 'Voluntary consultation only: no call limit, no gates'),
    flag('outcomeLogging', 'Outcome logging', 'Lets the agent record whether advice was adopted and validated'),
  ].map((row) => ({ ...row, value: config[row.id as keyof AdvisorConfig] ? 'on' : 'off' }))
  return [
    {
      id: 'advisor',
      label: 'Advisor',
      hint: 'auto: Codex advises Claude, Claude advises the rest',
      value: refName(config.advisor, 'auto'),
      change: (c, d) => ({ advisor: toRef(cycle(refChoices, refChoice(c.advisor), d)) }),
    },
    {
      id: 'fallback',
      label: 'Fallback advisor',
      hint: 'Tried once when the advisor fails; still one call',
      value: refName(config.fallback, 'none'),
      change: (c, d) => {
        const next = cycle(['none', ...ADVISOR_PROVIDER_CHOICES] as const, c.fallback ? c.fallback.provider : 'none', d)
        return { fallback: toRef(next === 'none' ? 'auto' : next) }
      },
    },
    {
      id: 'contextMaxChars',
      label: 'Conversation sent',
      hint: "Characters of the asking session's history, whole messages only",
      value:
        config.contextMaxChars === 0 ? 'none' : config.contextMaxChars >= ALL ? 'everything' : `${config.contextMaxChars.toLocaleString('en-US')} characters`,
      change: (c, d) => ({ contextMaxChars: cycle(contexts, contexts.find((option) => option >= c.contextMaxChars) ?? ALL, d) }),
    },
    {
      id: 'gitContext',
      label: 'Repository changes sent',
      hint: 'The most the agent may ask to show: none, a summary or the patch',
      value: config.gitContext,
      change: (c, d) => ({ gitContext: cycle(gits, c.gitContext, d) }),
    },
    {
      id: 'maxCallsPerSession',
      label: 'Calls per session',
      hint: 'Each consultation spends model usage',
      value: config.maxCallsPerSession === null ? 'unlimited' : String(config.maxCallsPerSession),
      change: (c, d) => ({ maxCallsPerSession: cycle(calls, calls.find((option) => option === c.maxCallsPerSession) ?? null, d) }),
    },
    ...flags,
  ]
}
