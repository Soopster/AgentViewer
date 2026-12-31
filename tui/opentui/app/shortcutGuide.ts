import { activeChordBindings, userCommandForChordId } from '../userKeys'
import { getPluginCommand } from '../../../lib/plugins/catalog'
import { pluginKeyContextLive, pluginKeyIsBindable } from './pluginCommands'
import type { PaletteCommand, PaneFocus } from './types'

type Focus = {
  effectiveFocus: PaneFocus
  sidebarView: string
  composerActive: boolean
  provider?: string | null
  inspectable?: boolean
  matches: boolean
  diff: boolean
  paging: boolean
  tabs: boolean
  rail: boolean
  panel: boolean
  tasks: boolean
  split: boolean
}

export function shortcutGuide(available: readonly PaletteCommand[], focus: Focus) {
  const sidebar = focus.effectiveFocus === 'sessions'
  const reader = !sidebar && !focus.composerActive
  const sessions = sidebar && focus.sidebarView === 'sessions'
  const diff = reader && focus.diff
  const title = focus.composerActive ? 'Composer' : sidebar ? (sessions ? 'Sessions' : 'Coordinator') : diff ? 'Diff' : 'Transcript'
  // Resolve each alias independently. A rebound command chord can remain
  // available even when the ordinary single-key route belongs to another pane.
  const conditions: Record<string, boolean> = {
    'outside diff': !diff,
    'non-diff matches': reader && focus.matches && !diff,
    'no fleet paging': reader && !focus.paging,
    'paged fleet': focus.paging,
    'rail shown': focus.rail,
    'outside panel': !focus.panel,
    'no search': !focus.matches,
    transcript: reader,
    sidebar,
    sessions,
    diff,
    matches: reader && focus.matches,
    panel: focus.panel,
    tasks: focus.tasks,
    tabs: focus.tabs,
    pane: focus.split,
    composer: focus.composerActive,
    'Claude composer': focus.composerActive && focus.provider === 'claude',
    idle: false,
  }
  const commands: PaletteCommand[] = []
  if (reader && focus.inspectable) commands.push({ id: 'inspect-current', label: 'Inspect message blocks and images', key: '⇧I', category: 'Transcript' })
  const prefixes = Object.keys(conditions)
  for (const command of available) {
    // These rows in the full catalog are hints without palette handlers.
    if (['surface-panel', 'surface-add', 'surface-cycle', 'surface-expand', 'surface-narrow', 'surface-wide'].includes(command.id)) continue
    const plugin = getPluginCommand(command.id)
    const keys: string[] = []
    for (const alias of command.key.split(' / ')) {
      if (!alias) continue
      if (alias.startsWith('⌃K ') || alias.startsWith('⌃B ')) {
        keys.push(alias)
        continue
      }
      if (plugin) {
        if (pluginKeyIsBindable(plugin) && pluginKeyContextLive(plugin.tuiKeyContext, focus)) keys.push(alias)
        continue
      }
      if (focus.composerActive && !alias.includes('composer ')) continue
      if (
        !reader &&
        [
          'fold',
          'fold-parent',
          'copy',
          'reply',
          'page-prev',
          'page-next',
          'live',
          'unread',
          'mark',
          'conversation-prev',
          'conversation-next',
          'technical-prev',
          'technical-next',
        ].includes(command.id)
      )
        continue
      if (diff && ['view-studio-edit', 'view-studio-clone', 'lightweight-windows'].includes(command.id)) continue
      const prefix = prefixes.find((name) => alias.startsWith(name + ' '))
      if (!prefix || conditions[prefix]) keys.push(prefix ? alias.slice(prefix.length + 1) : alias)
    }
    if (keys.length && command.id !== 'shortcut-guide') commands.push({ ...command, key: keys.join(' / ') })
  }
  for (const [key, binding] of activeChordBindings() ?? []) {
    if (userCommandForChordId(binding.command))
      commands.push({ id: binding.command, label: binding.label, key: '⌃K ' + (key === ' ' ? 'space' : key), category: 'App' })
  }
  return { title, commands }
}
