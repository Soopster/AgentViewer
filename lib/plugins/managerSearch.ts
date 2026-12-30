import type { AgentProvider } from '../types'
import type { PluginManifest, PluginRenderer } from './types'
import type { ProviderPlugin } from './providerPlugins'
import { isLocalManifest } from './localManifest'
import { pluginCategory } from './managerCategories'

export const PLUGIN_ENABLEMENT_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'enabled', label: 'Enabled' },
  { id: 'disabled', label: 'Disabled' },
] as const
export type PluginEnablementFilter = (typeof PLUGIN_ENABLEMENT_FILTERS)[number]['id']
const NO_DISABLED: ReadonlySet<string> = new Set()

export type PluginManagerContext = {
  readonly hasSession: boolean
  readonly hasRepository: boolean
  readonly provider: AgentProvider | undefined
}

/** Choose the plugin's settings or main surface before its auxiliary views. */
export function pluginManagerOpenCommand(entry: PluginManifest | ProviderPlugin, renderer: PluginRenderer, context: PluginManagerContext) {
  if (!('renderers' in entry) || !entry.renderers.includes(renderer)) return undefined
  const commands = entry.commands.filter((command) => {
    if (!command.opens || !command.renderers.includes(renderer)) return false
    const surface = entry.surfaces.find((candidate) => candidate.id === command.opens)
    if (!surface) return false
    const needsSession = command.requires === 'session' || command.scope === 'session' || surface.pin === 'session'
    const needsRepository = command.requires === 'repository' || command.scope === 'repository' || surface.pin === 'cwd' || surface.pin === 'path'
    return (
      (!needsSession || context.hasSession) &&
      (!needsRepository || context.hasRepository) &&
      (!command.providers || (context.provider !== undefined && command.providers.includes(context.provider)))
    )
  })
  return commands.find((command) => command.viewStudio) ?? commands.find((command) => command.id === entry.id || command.opens === entry.id) ?? commands[0]
}

export function matchesPluginSearch(query: string, fields: readonly (string | undefined | null)[]): boolean {
  const tokens = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const text = fields.filter(Boolean).join(' ').toLowerCase()
  return tokens.every((token) => text.includes(token))
}

// Catalog revisions replace manifest objects. Weak keys let removed mods
// disappear without rebuilding the bundled search index.
const searchText = new WeakMap<PluginManifest | ProviderPlugin, string>()
const byTitle = new Intl.Collator(undefined, { sensitivity: 'base' })
function pluginText(entry: PluginManifest | ProviderPlugin) {
  const cached = searchText.get(entry)
  if (cached !== undefined) return cached
  const text = [
    entry.id,
    entry.title,
    entry.description,
    pluginCategory(entry),
    ...('renderers' in entry
      ? [
          ...entry.renderers,
          isLocalManifest(entry) ? 'local mod' : 'bundled',
          ...entry.commands.flatMap((command) => [command.id, command.label, ...(command.keywords ?? [])]),
        ]
      : ['provider', entry.providerId]),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  searchText.set(entry, text)
  return text
}

/** Search metadata only; never activate a plugin to find it. */
export function filterPluginManagerEntries<T extends PluginManifest | ProviderPlugin>(
  entries: readonly T[],
  query: string,
  filter: PluginEnablementFilter = 'all',
  disabled: ReadonlySet<string> = NO_DISABLED,
): T[] {
  const tokens = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  return entries
    .filter((entry) => {
      if (filter !== 'all' && disabled.has(entry.id) !== (filter === 'disabled')) return false
      if (!tokens.length) return true
      const text = pluginText(entry)
      return tokens.every((token) => text.includes(token))
    })
    .sort((a, b) => byTitle.compare(a.title, b.title) || a.id.localeCompare(b.id))
}
