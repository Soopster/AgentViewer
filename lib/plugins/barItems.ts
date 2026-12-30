// Bar items: segments plugins add to a host status bar. A bundled plugin
// declares them in its manifest and answers them from a lazily loaded module; a
// mod answers them from its server module, through the mod widget poller. The
// host turns both into one list, so the bar that draws them imports no plugin.
import { createLazyRegistry } from '../extensions/lazyRegistry'
import { isPluginEnabled, subscribePluginEnablement } from './enablement'
import { isLocalManifest } from './localManifest'
import { watchLocalPluginWidget } from './useLocalPluginWidgets'
import { PLUGIN_API_VERSION, type PluginBarItemSpec, type PluginManifest, type PluginRenderer } from './types'
import type { PluginSchedulesService } from './schedules'
import type { FocusService } from './focusMode'

export type BarItemTone = 'dim' | 'good' | 'warn' | 'bad'
/** One line of a popover: a heading, or a label with its value. */
export type ReadingPopoverRow = { readonly label?: string; readonly value?: string; readonly tone?: BarItemTone; readonly heading?: boolean }
/** Detail shown when the reading is clicked. Only the composer strip draws it; a reading without one is not clickable for it. */
export type ReadingPopover = { readonly title?: string; readonly rows: readonly ReadingPopoverRow[]; readonly footer?: string }
/** What an item shows now; null hides it. */
export type BarItemReading = { readonly text: string; readonly tone?: BarItemTone; readonly detail?: string; readonly popover?: ReadingPopover }
export type BarItemContext = {
  readonly cwd: string
  readonly sessionKey: string | null
  readonly services: {
    readonly beads?: import('./beads').PluginBeadsService
    readonly schedules?: PluginSchedulesService
    readonly 'focus-mode'?: FocusService
    readonly projects?: import('./projects').PluginProjectsService
  }
}
/** Starts reading and returns how to stop. One source serves both renderers. */
export type BarItemSource = (context: BarItemContext, emit: (reading: BarItemReading | null) => void) => () => void
export type PluginBarItemModule = {
  readonly apiVersion: typeof PLUGIN_API_VERSION
  readonly pluginId: string
  readonly items: Readonly<Record<string, BarItemSource>>
  readonly deactivate?: () => void
}

/** One item as a bar sees it. */
export type ShellOverviewBarItem = {
  readonly key: string
  readonly label: string
  readonly glyph: string
  readonly enabled: boolean
  /** Changes when what the item reads from does, so a watcher knows to start again. */
  readonly id: string
  readonly watch: (listener: (reading: BarItemReading | null) => void) => () => void
  readonly run?: () => void
}

export const BAR_ITEM_TEXT_LIMIT = 40
export const POPOVER_MAX_ROWS = 40
export const POPOVER_TEXT_LIMIT = 120

const cleanText = (text: unknown, limit: number) =>
  typeof text === 'string'
    ? text
        .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g, ' ')
        .trim()
        .slice(0, limit)
    : ''
const decodeTone = (tone: unknown): BarItemTone | undefined => (tone === 'dim' || tone === 'good' || tone === 'warn' || tone === 'bad' ? tone : undefined)

/** A popover is untrusted like a reading: short single-line rows, a bounded count, known tones, or nothing. */
export function decodePopover(value: unknown): ReadingPopover | null {
  if (!value || typeof value !== 'object' || !Array.isArray((value as { rows?: unknown }).rows)) return null
  const raw = value as { title?: unknown; rows: unknown[]; footer?: unknown }
  const rows: ReadingPopoverRow[] = []
  for (const entry of raw.rows.slice(0, POPOVER_MAX_ROWS)) {
    if (!entry || typeof entry !== 'object') continue
    const row = entry as Record<string, unknown>
    const label = cleanText(row.label, POPOVER_TEXT_LIMIT)
    const text = cleanText(row.value, POPOVER_TEXT_LIMIT)
    if (!label && !text) continue
    const tone = decodeTone(row.tone)
    rows.push({ ...(label ? { label } : {}), ...(text ? { value: text } : {}), ...(tone ? { tone } : {}), ...(row.heading === true ? { heading: true } : {}) })
  }
  if (rows.length === 0) return null
  const title = cleanText(raw.title, 60)
  const footer = cleanText(raw.footer, POPOVER_TEXT_LIMIT)
  return { rows, ...(title ? { title } : {}), ...(footer ? { footer } : {}) }
}

/** A reading is untrusted: one short line and a known tone, or nothing. */
export function decodeBarItemReading(value: unknown): BarItemReading | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const clean = (text: unknown) => (typeof text === 'string' ? text.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim() : '')
  const text = clean(raw.text)
  if (!text) return null
  const tone = raw.tone === 'dim' || raw.tone === 'good' || raw.tone === 'warn' || raw.tone === 'bad' ? raw.tone : undefined
  const detail = clean(raw.detail).slice(0, 400)
  const popover = decodePopover(raw.popover)
  return {
    text: text.length > BAR_ITEM_TEXT_LIMIT ? `${text.slice(0, BAR_ITEM_TEXT_LIMIT - 1)}…` : text,
    ...(tone ? { tone } : {}),
    ...(detail ? { detail } : {}),
    ...(popover ? { popover } : {}),
  }
}

/** `field` picks which manifest list the loaders answer: the Omni bar's, or the composer strip's. */
export function createBarItemRegistry(
  loaders: Readonly<Record<string, () => Promise<PluginBarItemModule>>>,
  manifests: readonly PluginManifest[],
  field: 'barItems' | 'stripItems' = 'barItems',
) {
  const contributors = manifests.filter((manifest) => manifest[field]?.length)
  for (const manifest of contributors) {
    if (!Object.hasOwn(loaders, manifest.id)) throw new Error(`Plugin ${manifest.id} declares bar items but has no bar item loader`)
  }
  const registry = createLazyRegistry(loaders, (id, module) => {
    const manifest = contributors.find((entry) => entry.id === id)
    if (!manifest || module?.apiVersion !== PLUGIN_API_VERSION || module.pluginId !== id) throw new Error(`Plugin ${id} bar item API or identity mismatch`)
    for (const item of manifest[field] ?? []) if (typeof module.items?.[item.id] !== 'function') throw new Error(`Plugin ${id} has no bar item ${item.id}`)
  })
  subscribePluginEnablement(() => {
    for (const manifest of contributors) {
      if (isPluginEnabled(manifest.id)) continue
      const loaded = registry.peek(manifest.id)
      registry.evict(manifest.id)
      try {
        loaded?.deactivate?.()
      } catch (error) {
        console.error(`Plugin ${manifest.id} bar item cleanup failed:`, error)
      }
    }
  })
  return registry
}
export type BarItemRegistry = ReturnType<typeof createBarItemRegistry>

/** A failing or stopped source shows nothing; it never reaches the bar. */
export function watchBundled(
  registry: BarItemRegistry,
  pluginId: string,
  itemId: string,
  context: () => BarItemContext,
  listener: (reading: BarItemReading | null) => void,
): () => void {
  let stopped = false
  let stop: (() => void) | undefined
  const fail = (error: unknown) => {
    if (error instanceof Error && error.name === 'AbortError') return
    console.error(`Plugin ${pluginId} bar item ${itemId} failed:`, error)
    if (!stopped) listener(null)
  }
  registry
    .get(pluginId)
    .then((module) => {
      if (stopped || !isPluginEnabled(pluginId)) return
      stop = module.items[itemId]!(context(), (value) => {
        if (!stopped) listener(decodeBarItemReading(value))
      })
    })
    .catch(fail)
  return () => {
    stopped = true
    try {
      stop?.()
    } catch (error) {
      fail(error)
    }
  }
}

export function listBarItems(options: {
  renderer: PluginRenderer
  manifests: readonly PluginManifest[]
  disabled: ReadonlySet<string>
  registry: BarItemRegistry
  context: BarItemContext
  runCommand: (id: string) => void
}): ShellOverviewBarItem[] {
  const { renderer, manifests, disabled, registry, context, runCommand } = options
  return manifests
    .filter((manifest) => manifest.renderers.includes(renderer) && !disabled.has(manifest.id))
    .flatMap((manifest) =>
      (manifest.barItems ?? []).map((spec: PluginBarItemSpec) => ({
        key: `${manifest.id}:${spec.id}`,
        label: spec.label,
        glyph: spec.glyph ?? '·',
        enabled: spec.enabled === true,
        id: JSON.stringify([manifest.id, spec.id, context.cwd, context.sessionKey]),
        watch: (listener: (reading: BarItemReading | null) => void) =>
          isLocalManifest(manifest)
            ? watchLocalPluginWidget(manifest.id, spec.id, (content) =>
                listener(
                  content
                    ? decodeBarItemReading({
                        text: content.lines[0],
                        tone: content.tone === 'error' ? 'bad' : content.tone === 'warning' ? 'warn' : content.tone === 'success' ? 'good' : 'dim',
                        detail: content.lines.join(' · '),
                      })
                    : null,
                ),
              )
            : watchBundled(registry, manifest.id, spec.id, () => context, listener),
        ...(spec.command ? { run: () => runCommand(spec.command!) } : {}),
      })),
    )
}
