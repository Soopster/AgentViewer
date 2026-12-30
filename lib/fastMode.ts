// Fast mode: the same model served quicker for more usage. Claude takes it as a session setting, Codex as a
// per-turn service tier. No Node imports: both composers read this.
import type { AgentProvider, SessionModelInfo } from './types'

export const CODEX_FAST_TIER = 'priority'

export function providerHasFastMode(provider: AgentProvider | null | undefined): provider is 'claude' | 'codex' {
  return provider === 'claude' || provider === 'codex'
}

/** Null while the model is unknown: the provider then decides, and a Claude turn reports back what it did. */
export function modelHasFastMode(models: readonly SessionModelInfo[], model: string | null | undefined): boolean | null {
  if (models.length === 0) return null
  const wanted = model || 'default'
  const info = models.find((entry) => entry.value === wanted) ?? models.find((entry) => entry.resolvedModel === wanted)
  return info ? info.supportsFastMode === true : null
}

const DISABLED_REASONS: Record<string, string> = {
  free: 'it needs a paid plan',
  preference: 'it is turned off in your Claude settings',
  extra_usage_disabled: 'extra usage is not enabled on this account',
  network_error: 'its availability could not be checked',
  not_first_party: 'it is only available directly from Anthropic',
  disabled_by_env: 'an environment variable turns it off',
  model_not_allowed: 'this model does not have it',
}

/** What to tell someone who asked for fast mode when Claude's result says the turn did not get it. */
export function fastModeShortfall(frame: unknown): string | null {
  const record = frame && typeof frame === 'object' ? (frame as Record<string, unknown>) : null
  if (record?.type !== 'result') return null
  if (record.fast_mode_state === 'cooldown') return 'Fast mode is paused after a rate limit, so this turn ran at standard speed'
  if (record.fast_mode_state !== 'off') return null
  const reason = typeof record.fast_mode_disabled_reason === 'string' ? DISABLED_REASONS[record.fast_mode_disabled_reason] : undefined
  return `This turn ran at standard speed: ${reason ?? 'fast mode was not available for it'}`
}
