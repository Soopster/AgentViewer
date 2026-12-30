// Whether any plugin could present tool cards at all: a synchronous, cheap
// answer for the read path, which runs on every poll and must not load the
// behavior host (or anything else) when no plugin declares the hook.
import { PLUGIN_MANIFESTS } from './catalog'
import { localPluginDiscovery } from './localPlugins'
import { isPluginEnabled } from './enablement'
import type { PluginManifest } from './types'

const presentsCards = (manifest: PluginManifest) => Boolean(manifest.behavior?.hooks.some((hook) => hook === 'toolCard' || hook === 'transcriptCard'))

export function pluginsMayPresentToolCards(): boolean {
  if ((PLUGIN_MANIFESTS as readonly PluginManifest[]).some(presentsCards)) return true
  try {
    return localPluginDiscovery().plugins.some((plugin) => presentsCards(plugin.manifest))
  } catch {
    return false
  }
}

/** Bundled plugins whose cards follow from the call, its result and the rules below, and nothing else. */
const REPEATABLE = new Set(['adaptive-ui', 'web-results'])

/**
 * Changes whenever a tool call could be presented differently, so a card may be kept with it.
 * Null when that cannot be told: a mod's own code may answer from anything.
 */
export async function toolCardsRevision(): Promise<string | null> {
  const local = localPluginDiscovery().plugins.filter((plugin) => isPluginEnabled(plugin.manifest.id))
  if (local.some((plugin) => presentsCards(plugin.manifest))) return null
  const bundled = (PLUGIN_MANIFESTS as readonly PluginManifest[]).filter((manifest) => presentsCards(manifest) && isPluginEnabled(manifest.id))
  if (bundled.some((manifest) => !REPEATABLE.has(manifest.id))) return null
  if (!bundled.some((manifest) => manifest.id === 'adaptive-ui')) return ''
  const { loadEffectiveCardRules } = await import('../adaptiveUi/store')
  return JSON.stringify(
    loadEffectiveCardRules(local.flatMap((plugin) => ('dir' in plugin ? [{ id: plugin.manifest.id, dir: plugin.dir as string }] : []))).rules,
  )
}
