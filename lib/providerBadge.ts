import type { AgentProvider } from './types'

const BADGES: Readonly<Record<string, string>> = {
  claude: 'CC',
  codex: 'CX',
  opencode: 'OC',
  copilot: 'GH',
  pi: 'PI',
  'claude-acp': 'CC',
  'codex-acp': 'CX',
  acp: 'AC',
}
/** Two letters for a provider, where a file explorer shows the file type. */
export const providerBadge = (provider: AgentProvider | undefined) => BADGES[provider ?? 'claude'] ?? 'AI'
