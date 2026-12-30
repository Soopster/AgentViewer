// Lazy activation of a renderer's plugin views. Listing commands, restoring a
// layout or switching sessions reads manifests only; a view module loads the
// first time one of its surfaces is shown, once per isolate, with concurrent
// loads deduplicated and a failed load or validation evicted so Retry works.
import { disposePluginResources } from './lifecycle'
import { isPluginEnabled, subscribePluginEnablement } from './enablement'
import { createLazyRegistry } from '../extensions/lazyRegistry'
import { PLUGIN_MANIFESTS, listLocalPluginManifests, subscribeLocalPlugins, type PluginId } from './catalog'
import type { LocalPluginManifest } from './localManifest'
import { PLUGIN_API_VERSION, type PluginManifest, type PluginRenderer, type PluginServiceId, type PluginViewModule } from './types'

export function createPluginViewRegistry<View>(
  renderer: PluginRenderer,
  loaders: Readonly<Partial<Record<PluginId, () => Promise<PluginViewModule<View>>>>>,
  hostServices: readonly PluginServiceId[],
  manifests: readonly PluginManifest[] = PLUGIN_MANIFESTS,
  /** Builds a mod's views, which have no static loader. Same validation, enablement and eviction as a built-in's. */
  localModule?: (manifest: LocalPluginManifest) => Promise<PluginViewModule<View>>,
) {
  const supported = manifests.filter((manifest) => manifest.renderers.includes(renderer) && manifest.surfaces.length > 0)
  for (const manifest of supported) {
    if (!loaders[manifest.id as PluginId]) throw new Error(`Plugin ${manifest.id} declares the ${renderer} renderer but has no ${renderer} loader`)
  }
  const registry = createLazyRegistry<string, PluginViewModule<View>>(loaders as Record<string, () => Promise<PluginViewModule<View>>>, (id, module) =>
    validatePluginViewModule(
      renderer,
      manifests.find((manifest) => manifest.id === id),
      module,
      hostServices,
    ),
  )
  const deactivate = (id: string) => {
    const loaded = registry.peek(id)
    registry.evict(id)
    disposePluginResources(id)
    try {
      loaded?.deactivate?.()
    } catch (error) {
      console.error(`Plugin ${id} deactivation failed:`, error)
    }
  }
  // Mods: one in-flight or resolved module per id, evicted when the mod is
  // turned off or the mods are re-registered (a changed plugin.json).
  const localResolved = new Map<string, PluginViewModule<View>>()
  const localLoading = new Map<string, Promise<PluginViewModule<View>>>()
  const deactivateLocal = (id: string) => {
    const loaded = localResolved.get(id)
    localResolved.delete(id)
    localLoading.delete(id)
    disposePluginResources(id)
    try {
      loaded?.deactivate?.()
    } catch (error) {
      console.error(`Plugin ${id} deactivation failed:`, error)
    }
  }
  const loadLocal = (manifest: LocalPluginManifest) => {
    const resolved = localResolved.get(manifest.id)
    if (resolved) return Promise.resolve(resolved)
    const pending = localLoading.get(manifest.id)
    if (pending) return pending
    const promise = localModule!(manifest)
      .then((module) => {
        if (localLoading.get(manifest.id) !== promise) {
          const error = new Error(`Plugin ${manifest.id} was deactivated while loading`)
          error.name = 'AbortError'
          throw error
        }
        validatePluginViewModule(renderer, manifest, module, hostServices)
        localResolved.set(manifest.id, module)
        return module
      })
      .finally(() => {
        if (localLoading.get(manifest.id) === promise) localLoading.delete(manifest.id)
      })
    localLoading.set(manifest.id, promise)
    return promise
  }
  let disposed = false
  const unsubscribe = subscribePluginEnablement(() => {
    for (const manifest of supported) if (!isPluginEnabled(manifest.id)) deactivate(manifest.id)
    for (const id of [...localResolved.keys(), ...localLoading.keys()]) if (!isPluginEnabled(id)) deactivateLocal(id)
  })
  const unsubscribeLocal = subscribeLocalPlugins(() => {
    for (const id of new Set([...localResolved.keys(), ...localLoading.keys()])) deactivateLocal(id)
  })
  return {
    dispose() {
      if (disposed) return
      disposed = true
      unsubscribe()
      unsubscribeLocal()
      for (const manifest of supported) deactivate(manifest.id)
      for (const id of new Set([...localResolved.keys(), ...localLoading.keys()])) deactivateLocal(id)
    },
    load(id: string) {
      if (disposed || !isPluginEnabled(id)) {
        const error = new Error(`Plugin ${id} is disabled or its registry was disposed`)
        error.name = 'AbortError'
        return Promise.reject(error)
      }
      if (!Object.hasOwn(loaders, id)) {
        const local = localModule && listLocalPluginManifests().find((manifest) => manifest.id === id && manifest.renderers.includes(renderer))
        if (local) return loadLocal(local)
      }
      return registry.get(id)
    },
    peek: (id: string) => registry.peek(id) ?? localResolved.get(id),
    /** True once a plugin's views are in memory: a smoke's proof of laziness. */
    isLoaded: (id: string) => registry.peek(id) !== undefined || localResolved.has(id),
  }
}

/** API mismatches are rejected before a view mounts, never inside it. */
export function validatePluginViewModule<View>(
  renderer: PluginRenderer,
  manifest: PluginManifest | undefined,
  module: PluginViewModule<View>,
  hostServices: readonly PluginServiceId[],
): void {
  if (!manifest) throw new Error('Unknown plugin')
  if (!module || module.apiVersion !== PLUGIN_API_VERSION || manifest.apiVersion !== PLUGIN_API_VERSION) {
    throw new Error(`Plugin ${manifest.id} targets API ${String(module?.apiVersion)}; this host supports ${PLUGIN_API_VERSION}`)
  }
  if (module.deactivate !== undefined && typeof module.deactivate !== 'function') throw new Error(`Plugin ${manifest.id} has an invalid deactivation hook`)
  if (module.pluginId !== manifest.id) throw new Error(`Plugin module identity mismatch: ${manifest.id} / ${module.pluginId}`)
  for (const surface of manifest.surfaces) {
    const view = module.views[surface.id] as unknown
    // A component is a function, or an object for memo/forwardRef wrappers.
    if (!view || (typeof view !== 'function' && typeof view !== 'object'))
      throw new Error(`Plugin ${manifest.id} has no ${renderer} view for surface ${surface.id}`)
    const missing = surface.services.filter((service) => !hostServices.includes(service))
    if (missing.length) throw new Error(`Plugin ${manifest.id} needs services this host lacks: ${missing.join(', ')}`)
  }
}

export function pluginStateVersions(manifests: readonly PluginManifest[] = PLUGIN_MANIFESTS): Record<string, number> {
  return Object.fromEntries(manifests.map((manifest) => [manifest.id, manifest.stateVersion]))
}

/** Resolve the capabilities actually offered to one mounted view. Optional services stay optional. */
export function resolvePluginServices<T extends object>(
  surface: { id: string; services: readonly PluginServiceId[]; optionalServices?: readonly PluginServiceId[] },
  offered: T,
): { services: T; error: Error | null } {
  const declared = new Set<string>([...surface.services, ...(surface.optionalServices ?? [])])
  const services = Object.fromEntries(Object.entries(offered).filter(([id, value]) => declared.has(id) && value != null)) as T
  const missing = surface.services.filter((id) => !(id in services))
  return { services, error: missing.length ? new Error(`Surface ${surface.id} needs services this view lacks: ${missing.join(', ')}`) : null }
}
