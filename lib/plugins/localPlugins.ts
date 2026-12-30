// Discovering local plugins ("mods") — node-only.
//
// They live in the USER's config directory, never the project's:
//   $BRUMBY_PLUGINS_DIR, else $XDG_CONFIG_HOME/brumby/plugins,
//   else ~/.config/brumby/plugins
// with one directory per plugin holding plugin.json and a server module
// (server.mjs, server.js or server.ts). A plugin read from a cloned repository
// would run its author's code the first time a turn was sent there — the same
// rule keys.json and the Coordinator's command hooks follow.
//
// App-shipped mods use explicit imports alongside config-directory mods.
// Discovery is synchronous and cached per explicit reload revision. Web/TUI
// inspection heartbeats observe reload markers without scanning project folders.
// Refused declarations are reported without loading executable code.
import compactMemoryTranscript from '../../plugins/compact-memory-transcript/plugin.json'
import { readModReloadRequest, readModReloadRequestRecent } from './modReload'
import { ensureModWatcher } from './modWatch'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PLUGIN_MANIFESTS } from './catalog'
import { parseLocalPluginManifest, localManifestNeedsServer, type LocalPluginManifest } from './localManifest'

const SERVER_ENTRIES = ['server.mjs', 'server.js', 'server.ts']

type InstalledMod = { readonly manifest: LocalPluginManifest; readonly dir: string; readonly entry: string | null }
type BundledMod = {
  readonly manifest: LocalPluginManifest
  readonly loadServerModule: () => Promise<Record<string, unknown>>
}
export type LocalPlugin = InstalledMod | BundledMod

// Explicit imports include these files in the npm, standalone Web and desktop
// builds without ever resolving an executable relative to the user's cwd.
const BUNDLED_MODS = [
  {
    raw: compactMemoryTranscript,
    loadServerModule: () => import('../../plugins/compact-memory-transcript/server.mjs'),
  },
] as const

const bundledMods: readonly BundledMod[] = BUNDLED_MODS.map(({ raw, loadServerModule }) => {
  const { manifest, problems } = parseLocalPluginManifest(raw, new Set(PLUGIN_MANIFESTS.map((plugin) => plugin.id)))
  if (!manifest) throw new Error(`Invalid bundled mod ${raw.id}: ${problems.join(', ')}`)
  return { manifest, loadServerModule }
})
export type LocalPluginProblem = { readonly dir: string; readonly id: string | null; readonly problems: readonly string[] }
export type LocalPluginDiscovery = {
  readonly revision?: string
  readonly dir: string
  readonly plugins: readonly LocalPlugin[]
  readonly refused: readonly LocalPluginProblem[]
}

export function localPluginsDir(env: Record<string, string | undefined> = process.env): string {
  if (env.BRUMBY_PLUGINS_DIR) return path.resolve(env.BRUMBY_PLUGINS_DIR)
  const config = env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
  return path.join(config, 'brumby', 'plugins')
}

function discoverDirectories(dir: string, directories: readonly string[], revision?: string): LocalPluginDiscovery {
  const plugins: LocalPlugin[] = []
  const refused: LocalPluginProblem[] = []
  const reserved = new Set<string>(PLUGIN_MANIFESTS.map((manifest) => manifest.id))
  for (const pluginDir of [...new Set(directories)]) {
    try {
      if (!statSync(pluginDir).isDirectory()) continue
    } catch {
      refused.push({ dir: pluginDir, id: null, problems: ['directory is unavailable'] })
      continue
    }
    const manifestFile = path.join(pluginDir, 'plugin.json')
    if (!existsSync(manifestFile)) {
      refused.push({ dir: pluginDir, id: null, problems: ['no plugin.json'] })
      continue
    }
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(manifestFile, 'utf8'))
    } catch (error) {
      refused.push({ dir: pluginDir, id: null, problems: [`plugin.json does not parse: ${error instanceof Error ? error.message : String(error)}`] })
      continue
    }
    const { manifest, problems } = parseLocalPluginManifest(raw, reserved)
    const entry = SERVER_ENTRIES.map((file) => path.join(/* turbopackIgnore: true */ pluginDir, file)).find((file) => existsSync(file)) ?? null
    if (manifest && !entry && localManifestNeedsServer(manifest)) problems.push(`no server module (${SERVER_ENTRIES.join(', ')})`)
    if (!manifest || problems.length) {
      refused.push({ dir: pluginDir, id: manifest?.id ?? (typeof (raw as { id?: unknown })?.id === 'string' ? (raw as { id: string }).id : null), problems })
      continue
    }
    reserved.add(manifest.id)
    plugins.push({ manifest, dir: pluginDir, entry })
  }
  return { dir, plugins, refused, ...(revision ? { revision } : {}) }
}
function installedDirectories(dir: string): string[] {
  try {
    return readdirSync(dir)
      .sort()
      .filter((name) => !name.startsWith('.'))
      .map((name) => path.join(dir, name))
  } catch {
    return []
  }
}
export function discoverLocalPlugins(dir = localPluginsDir()): LocalPluginDiscovery {
  return discoverDirectories(dir, installedDirectories(dir))
}
const reloadListeners = new Set<(previous: LocalPluginDiscovery, next: LocalPluginDiscovery) => void>()
export function subscribeLocalPluginReload(listener: (previous: LocalPluginDiscovery, next: LocalPluginDiscovery) => void): () => void {
  reloadListeners.add(listener)
  return () => {
    reloadListeners.delete(listener)
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __brumbyLocalPlugins: LocalPluginDiscovery | undefined
}

/** The process's discovery, read once. */
export function localPluginDiscovery(): LocalPluginDiscovery {
  const request = readModReloadRequestRecent()
  const dir = localPluginsDir()
  // Editing a mod reloads it: watch the directories this discovery reads (once per process).
  ensureModWatcher(() => [dir, ...readModReloadRequestRecent().developmentDirs])
  const previous = globalThis.__brumbyLocalPlugins
  if (previous?.revision === request.revision && previous.dir === dir) return previous
  const discovered = discoverDirectories(dir, [...installedDirectories(dir), ...request.developmentDirs], request.revision)
  const configuredIds = new Set(discovered.plugins.map((plugin) => plugin.manifest.id))
  // Keep any existing user-installed or development copy and its saved settings.
  const next = { ...discovered, plugins: [...discovered.plugins, ...bundledMods.filter((plugin) => !configuredIds.has(plugin.manifest.id))] }
  globalThis.__brumbyLocalPlugins = next
  if (previous)
    for (const listener of [...reloadListeners]) {
      try {
        listener(previous, next)
      } catch (error) {
        console.error('Mod reload cleanup failed:', error)
      }
    }
  return next
}

/** Test seam and `--reload`-style refresh: forget the cached discovery. */
export function resetLocalPluginDiscovery(): void {
  globalThis.__brumbyLocalPlugins = undefined
}
