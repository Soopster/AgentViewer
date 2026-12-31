import { listPluginSurfaces } from '../../../lib/plugins/catalog'
import { listPluginCommands } from '../../../lib/plugins/catalog'
import type { AgentProvider } from '../../../lib/types'
import type { PaletteCommand } from './types'
import { POPOVER_WINDOWS } from '../popoverWindows'
import { activeChordBindings } from '../userKeys'
import { PORTABLE_COMMAND_CHORDS } from '../shortcutKeys'
import { splitCommandKey } from '../splitPaneState'

// The built-in views, their labels and descriptions live in one table (tui/viewSpec.ts).
export { TRANSCRIPT_VIEWS, TRANSCRIPT_VIEW_LABELS, TRANSCRIPT_VIEW_DESCRIPTIONS } from '../../viewSpec'
export const COMMAND_CATEGORY_ORDER = ['Navigation', 'Transcript', 'Session', 'Coordination', 'Worktree', 'Tabs', 'View', 'App'] as const
export const RUNNING_INSIDE_TMUX = Boolean(process.env.TMUX)
export const FLEET_PAGE_SIZE = 9
const HAND_LISTED_PANEL_WINDOWS = new Set(['terminal', 'diff', 'files', 'browser', 'pull-request'])

// keys.json loads after this module, once the command ids are known. Invert
// the dispatch table once per installation so rebindings also reach ? and Omni.
let chordSource: unknown
const chordLabels = new Map<string, string[]>()
function commandShortcut(id: string, direct: string) {
  const bindings = activeChordBindings()
  if (bindings !== chordSource) {
    chordSource = bindings
    chordLabels.clear()
    for (const [key, { command }] of bindings ?? Object.entries(PORTABLE_COMMAND_CHORDS)) {
      const labels = chordLabels.get(command) ?? []
      labels.push('⌃K ' + (key === ' ' ? 'space' : key))
      chordLabels.set(command, labels)
    }
  }
  const chords = chordLabels.get(id)
  return chords ? [...chords, direct].filter(Boolean).join(' / ') : direct
}

const entries: PaletteCommand[] = [
  { id: 'engineering-view', label: 'Engineering view', key: '', category: 'View' },
  { id: 'view-studio-new', label: 'View: New custom view…', key: '', category: 'View' },
  { id: 'view-studio-edit', label: 'View: Customise the current view…', key: 'v e', category: 'View' },
  { id: 'view-studio-clone', label: 'View: Clone the current view into a new one…', key: 'v c / v n', category: 'View' },
  // Navigation
  { id: 'move-prev', label: 'Move to previous item', key: 'k / ↑', category: 'Navigation' },
  { id: 'move-next', label: 'Move to next item', key: 'j / ↓', category: 'Navigation' },
  { id: 'first', label: 'Jump to first item', key: 'g', category: 'Navigation' },
  { id: 'last', label: 'Jump to last item', key: '⇧G', category: 'Navigation' },
  { id: 'page-prev', label: 'Page transcript up', key: 'PgUp / ⌃U', category: 'Navigation' },
  { id: 'page-next', label: 'Page transcript down', key: 'PgDn / ⌃D', category: 'Navigation' },
  { id: 'focus-next', label: 'Move focus', key: 'Tab', category: 'Navigation' },
  { id: 'live', label: 'Jump to live tail', key: 'f', category: 'Navigation' },
  { id: 'unread', label: 'Jump to first unread', key: 'u', category: 'Navigation' },
  { id: 'mark', label: 'Jump to resume marker', key: 'outside diff m', category: 'Navigation' },
  // Transcript
  { id: 'search', label: 'Search messages', key: 'transcript /', category: 'Transcript' },
  { id: 'session-search', label: 'Search sessions', key: 'sidebar /', category: 'Session' },
  { id: 'next-attention', label: 'Jump to next attention item', key: 'outside panel ⌃N', category: 'Session' },
  { id: 'pr-watch', label: 'Pull request: watch it and wake the agent (toggle)', key: '', category: 'Session' },
  { id: 'pr-next-step', label: 'Pull request: do the next step (fix checks, conflicts, review)', key: '', category: 'Session' },
  { id: 'search-prev', label: 'Previous search match', key: 'matches ⇧N', category: 'Transcript' },
  { id: 'search-next', label: 'Next search match', key: 'non-diff matches n', category: 'Transcript' },
  { id: 'conversation-prev', label: 'Previous conversation card', key: '(', category: 'Transcript' },
  { id: 'conversation-next', label: 'Next conversation card', key: ')', category: 'Transcript' },
  { id: 'technical-prev', label: 'Previous technical card', key: 'no fleet paging {', category: 'Transcript' },
  { id: 'technical-next', label: 'Next technical card', key: 'no fleet paging }', category: 'Transcript' },
  { id: 'fold', label: 'Fold/expand card', key: 'e', category: 'Transcript' },
  { id: 'fold-parent', label: 'Open questions or fold parent card', key: 'Enter', category: 'Transcript' },
  { id: 'copy', label: 'Copy selected message', key: 'y', category: 'Transcript' },
  { id: 'reply', label: 'Reply to selected message', key: '⇧Q', category: 'Transcript' },
  { id: 'turn-outline', label: 'Turn outline: jump to any prompt', key: '', category: 'Transcript' },
  { id: 'bookmark-toggle', label: 'Bookmark message', key: 'transcript b', category: 'Transcript' },
  { id: 'bookmark-prev', label: 'Jump to previous bookmark', key: 'transcript [', category: 'Transcript' },
  { id: 'bookmark-jump', label: 'Jump to next bookmark', key: 'transcript ]', category: 'Transcript' },
  { id: 'tasks', label: 'Open task panel (⇧T cycles tasks/agents/off)', key: '⇧T', category: 'Transcript' },
  { id: 'surface-panel', label: 'Surface panel (browser/shell/files/diff/PR/agents)', key: '⇧O', category: 'Transcript' },
  { id: 'surface-add', label: 'Add a surface tab', key: 'panel ⌃T', category: 'Transcript' },
  { id: 'surface-cycle', label: 'Next/previous surface tab', key: 'panel ⌃N/⌃P', category: 'Transcript' },
  { id: 'surface-expand', label: 'Expand/restore surface panel', key: 'panel =', category: 'Transcript' },
  { id: 'window-identify', label: 'Identify windows', key: '', category: 'View' },
  { id: 'window-manage', label: 'Manage windows', key: '', category: 'View' },
  { id: 'window-menu', label: 'Focused window menu', key: splitCommandKey('Enter', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'window-layout', label: 'Window layout (move, arrange, full screen)', key: splitCommandKey('w', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'window-terminal', label: 'Shell and processes in a window', key: '', category: 'View' },
  { id: 'window-diff', label: 'Diff in a window', key: '', category: 'View' },
  { id: 'window-files', label: 'Files in a window', key: '', category: 'View' },
  { id: 'composer-target', label: 'Composer sends to… (session or terminal)', key: '', category: 'View' },
  { id: 'surface-to-tab', label: 'Move focused window or panel to a tab', key: '', category: 'View' },
  { id: 'window-terminal-new', label: 'Another shell in a window', key: '', category: 'View' },
  { id: 'window-browser', label: 'Browser in a window', key: '', category: 'View' },
  { id: 'window-pull-request', label: 'Pull request in a window', key: '', category: 'View' },
  { id: 'window-agents', label: 'Agents in a window', key: '', category: 'View' },
  ...Object.entries(POPOVER_WINDOWS).map(([kind, spec]) => ({ id: `popwin:${kind}`, label: spec.palette, key: '', category: 'View' as const })),
  // A plugin surface that is also a side-panel kind opens as a window from its
  // own metadata; only the host's older kinds above have hand-written entries.
  ...listPluginSurfaces('tui')
    .filter((surface) => surface.placements.includes('panel') && surface.placements.includes('window') && !HAND_LISTED_PANEL_WINDOWS.has(surface.id))
    .map((surface) => ({ id: `panelwin:${surface.id}`, label: surface.windowLabel, key: '', category: 'View' as const })),
  { id: 'tab-coordination', label: 'Agent control center in a new tab', key: '', category: 'View' },
  { id: 'tab-editor', label: 'Editor in a new tab', key: '', category: 'View' },
  { id: 'window-float', label: 'Float the focused window (or dock it)', key: splitCommandKey('f', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'window-float-shell', label: 'Shell in a floating window', key: '', category: 'View' },
  { id: 'surface-placement', label: 'Surface panel beside / under the panes', key: 'panel |', category: 'Transcript' },
  { id: 'surface-narrow', label: 'Narrow surface panel', key: 'panel <', category: 'Transcript' },
  { id: 'surface-wide', label: 'Widen surface panel', key: 'panel >', category: 'Transcript' },
  { id: 'tasks-expand', label: 'Expand/restore task panel', key: 'tasks =', category: 'Transcript' },
  { id: 'tasks-narrow', label: 'Narrow task panel', key: 'tasks -/_', category: 'Transcript' },
  { id: 'tasks-wide', label: 'Widen task panel', key: 'tasks +', category: 'Transcript' },
  // Session
  { id: 'composer', label: 'Open composer', key: 'c', category: 'Session' },
  { id: 'composer-window', label: 'Open composer window (⌃O outside detail views)', key: '⌃O', category: 'Session' },
  { id: 'clipboard-paste', label: 'Paste clipboard into composer', key: '⌃V', category: 'Session' },
  { id: 'composer-toggle', label: 'Show/hide composer', key: '⇧E', category: 'Session' },
  { id: 'composer-stash', label: 'Stash composer prompt', key: '', category: 'Session' },
  { id: 'composer-stash-pop', label: 'Pop composer stash', key: '', category: 'Session' },
  { id: 'composer-stash-list', label: 'List composer stash', key: '', category: 'Session' },
  { id: 'new', label: 'New agent session', key: 'no search ⇧N', category: 'Session' },
  { id: 'new-scratch', label: 'New scratch chat (no repository)', key: '', category: 'Session' },
  { id: 'rename', label: 'Rename session', key: 'rail shown ⌃R', category: 'Session' },
  { id: 'cli', label: 'Copy CLI resume command', key: '', category: 'Session' },
  { id: 'earlier-history', label: 'Load earlier history (before compactions)', key: '', category: 'Transcript' },
  { id: 'later-history', label: 'Load later history (put away while going back)', key: '', category: 'Transcript' },
  { id: 'transcript-pager', label: 'Open transcript in pager/editor', key: '', category: 'Transcript' },
  // Feature plugins contribute their own entries (lib/plugins/catalog.ts).
  ...listPluginCommands('tui').map((command) => ({
    id: command.id,
    label: command.label,
    key: command.tuiKey ? `${command.tuiKey.ctrl ? '⌃' : ''}${command.tuiKey.shift ? '⇧' : ''}${command.tuiKey.name.toUpperCase()}` : '',
    category: command.category,
  })),
  { id: 'plugins', label: 'Plugins: turn features on or off', key: '', category: 'View' },
  { id: 'attention', label: 'Attention inbox', key: '!', category: 'Session' },
  { id: 'worktree-new', label: 'New worktree task', key: '⇧F', category: 'Worktree' },
  { id: 'worktree-merge', label: 'Merge worktree task into main', key: '', category: 'Worktree' },
  { id: 'worktree-discard', label: 'Discard worktree task', key: '', category: 'Worktree' },
  { id: 'coord-cleanup', label: 'Clean completed worktrees', key: '', category: 'Coordination' },
  { id: 'coord-stop', label: 'Stop coordinated run', key: '', category: 'Coordination' },
  { id: 'fleet', label: 'Toggle fleet strip', key: 'outside diff ⇧A', category: 'View' },
  { id: 'fleet-prev', label: 'Previous fleet page', key: 'paged fleet {', category: 'View' },
  { id: 'fleet-next', label: 'Next fleet page', key: 'paged fleet }', category: 'View' },
  { id: 'provider', label: 'Switch provider', key: 'p', category: 'Session' },
  { id: 'sort', label: 'Toggle sidebar sort', key: 'sessions ⇧S', category: 'Session' },
  { id: 'scratch', label: 'Hide/show scratch sessions', key: 'sessions ⇧Y', category: 'Session' },
  { id: 'lift-spaces', label: 'Show pinned/running/needs-you from all Spaces', key: '', category: 'Session' },
  { id: 'settle', label: 'Settle/reopen session', key: 'sessions x', category: 'Session' },
  { id: 'settled', label: 'Show/hide settled sessions', key: '', category: 'Session' },
  { id: 'sidebar-view', label: 'Switch sidebar view', key: 'sidebar a', category: 'Session' },
  // Tabs
  { id: 'tabs-horizontal', label: 'Use horizontal tabs', key: '', category: 'Tabs' },
  { id: 'tabs-vertical', label: 'Use vertical tabs', key: '', category: 'Tabs' },
  { id: 'tab-toggle', label: 'Toggle tab bar', key: 'sidebar b', category: 'Tabs' },
  { id: 'tab-prev', label: 'Previous tab', key: 'tabs ←', category: 'Tabs' },
  { id: 'tab-next', label: 'Next tab', key: 'tabs →', category: 'Tabs' },
  { id: 'tab-close', label: 'Close current tab', key: 'transcript w', category: 'Tabs' },
  // View
  { id: 'theme', label: 'Switch theme', key: 't', category: 'View' },
  { id: 'thinking', label: 'Toggle thinking mode', key: 'i', category: 'View' },
  { id: 'density', label: 'Toggle density', key: 'd', category: 'View' },
  { id: 'sticky-headers', label: 'Toggle sticky prompt headers', key: 'l', category: 'View' },
  { id: 'lightweight-windows', label: 'Toggle lightweight windows (compact, folded, tail-loaded)', key: 'v tab', category: 'View' },
  { id: 'diff-layout', label: 'Toggle diff layout', key: 'diff s', category: 'View' },
  { id: 'view', label: 'Switch transcript view', key: 'outside diff v', category: 'View' },
  { id: 'width', label: 'Cycle layout: readable / centered / full', key: '⇧W', category: 'View' },
  { id: 'split-add', label: 'Split focused window right', key: splitCommandKey('%', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'split-add-stacked', label: 'Split focused window below', key: splitCommandKey('"', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'split-rotate', label: 'Rotate split layout', key: splitCommandKey('r', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'split-grow-reader', label: 'Grow focused pane', key: splitCommandKey('>', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'split-shrink-reader', label: 'Shrink focused pane', key: splitCommandKey('<', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'split-even', label: 'Even split sizes', key: splitCommandKey('=', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'window-next-attention', label: 'Next window needing attention', key: splitCommandKey('a', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'window-switcher', label: 'Workspace overview', key: splitCommandKey('p', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'window-broadcast', label: 'Broadcast prompt to session windows', key: splitCommandKey('b', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'window-stop-coordinator', label: 'Stop watching Coordinator run', key: '', category: 'View' },
  { id: 'workspaces-toggle', label: 'Toggle workspaces', key: splitCommandKey('W', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'spaces-switcher', label: 'Spaces and workspaces', key: splitCommandKey('S', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'window-redo', key: splitCommandKey('U', RUNNING_INSIDE_TMUX), label: 'Redo window change', category: 'View' },
  { id: 'window-reopen', key: splitCommandKey('X', RUNNING_INSIDE_TMUX), label: 'Reopen closed pane', category: 'View' },
  { id: 'window-recent', key: splitCommandKey('L', RUNNING_INSIDE_TMUX), label: 'Recent windows across workspaces', category: 'View' },
  { id: 'window-previous', key: splitCommandKey(';', RUNNING_INSIDE_TMUX), label: 'Focus previous pane', category: 'View' },
  { id: 'window-undo', label: 'Undo window change', key: splitCommandKey('u', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'command-help', label: 'Command chords', key: '⌃K ?', category: 'View' },
  { id: 'split-help', label: 'Split pane keybinds', key: splitCommandKey('?', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'split-close', label: 'Close split pane', key: splitCommandKey('x', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'split-focus', label: 'Focus next split pane', key: splitCommandKey('o', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'split-focus-prev', label: 'Focus previous split pane', key: '', category: 'View' },
  { id: 'split-focus-back', label: 'Focus a session pane', key: 'pane Esc', category: 'View' },
  { id: 'split-cycle', label: 'Next session in split pane', key: splitCommandKey('n', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'split-toggle', label: 'Toggle split panes', key: splitCommandKey('z', RUNNING_INSIDE_TMUX), category: 'View' },
  { id: 'rail', label: 'Toggle session rail', key: 'h', category: 'View' },
  { id: 'rail-narrow', label: 'Narrow session rail', key: 'sidebar [', category: 'View' },
  { id: 'rail-wide', label: 'Widen session rail', key: 'sidebar ]', category: 'View' },
  { id: 'focus', label: 'Toggle focus mode', key: 'z', category: 'View' },
  { id: 'fullscreen', label: 'Toggle fullscreen window', key: '⇧Z', category: 'View' },
  { id: 'tools', label: 'Toggle tool calls', key: '⇧X', category: 'View' },
  { id: 'velocity-scroll', label: 'Toggle velocity scroll', key: '⇧V', category: 'View' },
  { id: 'mode', label: 'Cycle provider mode', key: '', category: 'Session' },
  { id: 'model', label: 'Composer settings', key: 'Alt+M', category: 'Session' },
  { id: 'workflow', label: 'Toggle workflow tool', key: 'Claude composer ⌃W', category: 'Session' },
  { id: 'fast-mode', label: 'Toggle fast mode (Claude, Codex)', key: 'composer /fast', category: 'Session' },
  // App
  { id: 'shortcut-guide', label: 'Keyboard shortcut guide', key: '?', category: 'App' },
  { id: 'refresh', label: 'Refresh sessions', key: 'r', category: 'App' },
  { id: 'quit', label: 'Quit', key: 'q / idle ⌃C', category: 'App' },
]

export const COMMANDS = entries.map(({ key, ...entry }) => ({
  ...entry,
  get key() {
    return commandShortcut(entry.id, key)
  },
}))
type TuiCommandEquivalent = { palette: string } | { notice: string }
// Native CLI commands that belong to their terminal UI. Each is answered by the
// brumby surface that does the same job, or by why there is none, so no
// command a native user types ends in "cannot run".
const TUI_COMMAND_EQUIVALENTS: Record<string, { providers?: readonly AgentProvider[]; equivalent: TuiCommandEquivalent }> = {
  theme: { equivalent: { palette: 'theme' } },
  keymap: { equivalent: { palette: 'shortcut-guide' } },
  keybindings: { equivalent: { palette: 'shortcut-guide' } },
  settings: { providers: ['codex', 'pi'], equivalent: { palette: 'model' } },
  raw: { providers: ['codex'], equivalent: { palette: 'transcript-pager' } },
  multiagents: { providers: ['codex'], equivalent: { palette: 'coord-teammates' } },
  ide: { providers: ['claude'], equivalent: { palette: 'ide-bridge' } },
  vim: { equivalent: { notice: 'The composer has no Vim mode — ⌃O opens a larger composer window, and ⌃K v opens the transcript in $EDITOR' } },
  statusline: { equivalent: { notice: 'brumby draws its own status line: the composer footer shows model, context, effort and mode' } },
  title: { providers: ['codex'], equivalent: { notice: 'brumby names the terminal itself; the tab bar shows each conversation' } },
  pets: { providers: ['codex'], equivalent: { notice: 'brumby has no companion decorations' } },
  pet: { providers: ['codex'], equivalent: { notice: 'brumby has no companion decorations' } },
  realtime: { providers: ['codex'], equivalent: { notice: 'Voice sessions are not available in brumby — use the codex CLI for /realtime' } },
  'terminal-setup': { providers: ['claude'], equivalent: { notice: 'Not needed here: ⇧⏎ inserts a newline in brumby without terminal setup' } },
  'privacy-settings': { providers: ['claude'], equivalent: { notice: 'Privacy settings live in your claude.ai account settings (Privacy)' } },
  'release-notes': { providers: ['claude'], equivalent: { notice: 'Release notes: github.com/anthropics/claude-code/blob/main/CHANGELOG.md' } },
  'setup-default-sandbox': {
    providers: ['codex'],
    equivalent: { notice: 'Sandbox setup is for Codex on Windows — run /setup-default-sandbox in the codex CLI there' },
  },
  'sandbox-add-read-dir': {
    providers: ['codex'],
    equivalent: { notice: 'Readable directories belong to the Windows sandbox profile — run /sandbox-add-read-dir in the codex CLI there' },
  },
  hotkeys: { providers: ['pi'], equivalent: { palette: 'shortcut-guide' } },
  themes: { providers: ['opencode'], equivalent: { palette: 'theme' } },
  models: { providers: ['opencode'], equivalent: { palette: 'model' } },
  details: { providers: ['opencode'], equivalent: { palette: 'tools' } },
  thinking: { providers: ['opencode'], equivalent: { palette: 'thinking' } },
  status: { providers: ['opencode'], equivalent: { palette: 'diagnostics' } },
  agents: { providers: ['opencode'], equivalent: { notice: '⇧Tab switches the OpenCode agent (build, plan, …); the footer shows the current one' } },
  connect: {
    providers: ['opencode'],
    equivalent: { notice: 'Provider sign-in is `opencode auth login` in a terminal; brumby uses the credentials it stores' },
  },
  'scoped-models': { providers: ['pi'], equivalent: { palette: 'model' } },
  changelog: { providers: ['pi'], equivalent: { notice: 'Pi changelog: github.com/badlogic/pi-mono → packages/coding-agent/CHANGELOG.md' } },
  share: { providers: ['pi'], equivalent: { notice: 'Sharing publishes the session to a public gist — run /share in pi itself to do that deliberately' } },
  approve: {
    providers: ['codex'],
    equivalent: { notice: 'Nothing to approve: brumby does not route Codex commands through auto-review, so none are auto-denied' },
  },
}
export function tuiCommandEquivalent(provider: AgentProvider, command: string): TuiCommandEquivalent | null {
  if (provider === 'codex' && command === 'ide') {
    return { notice: 'Codex has no IDE link in brumby — @ mentions add files to the prompt' }
  }
  const entry = TUI_COMMAND_EQUIVALENTS[command]
  if (!entry || (entry.providers && !entry.providers.includes(provider))) return null
  return entry.equivalent
}
