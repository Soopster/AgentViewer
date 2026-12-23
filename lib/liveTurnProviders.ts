const PROVIDERS = new Set(['opencode', 'copilot', 'pi', 'acp', 'claude-acp', 'codex-acp'])

/** Whether a provider's running turn is drawn from lib/liveTurnRows.ts, whose rows already have their saved ids. */
export function hasLiveTurnRows(provider: string | undefined): boolean {
  return PROVIDERS.has(provider ?? '')
}
