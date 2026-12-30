import { type SlashCommandSuggestion } from '../../../lib/slashCommands'

// A TUI view, not a provider command: the web composer has no handoff, so it stays out of the shared catalog.
export { CODEX_LIVE_ASSISTANT_UUID, CLAUDE_LIVE_ASSISTANT_UUID_PREFIX } from '../../../lib/liveStreamRows'
export const TUI_HANDOFF_COMMAND: SlashCommandSuggestion = {
  command: '/handoff',
  description: 'Continue this conversation on another provider',
  argumentHint: '<provider>',
}

export const TUI_SLASH_HINTS: Record<string, string[]> = {
  claude: ['/sessions', '/message', '/clear', '/compact', '/help', '/model'],
  codex: ['/sessions', '/message', '/clear', '/diff', '/status', '/compact'],
  opencode: ['/sessions', '/message', '/clear', '/summarize', '/help'],
  copilot: ['/sessions', '/message', '/help', '/clear'],
  pi: ['/sessions', '/message', '/help', '/model', '/thinking', '/compact'],
}
