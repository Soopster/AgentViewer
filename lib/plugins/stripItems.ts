// Strip items: readings plugins add to the composer's status strip. A plugin
// declares them in its manifest (`stripItems`) and answers them from a lazily
// loaded module with the bar item shape, so one source serves both renderers.
// The host turns the readings into strip entries; the strip shapes, orders and
// hides them like its own (`stripPlugins` in the view spec).
import type { PluginManifest, PluginRenderer } from './types'
import type { BarItemReading, BarItemTone, ReadingPopover } from './barItems'

export type StripItemEntry = {
  readonly part: `plugin:${string}`
  readonly text: string
  readonly tone: BarItemTone
  readonly group: 'settings' | 'location' | 'stats'
  readonly order: number
  /** The command a click runs. */
  readonly command?: string
  /** Detail a click shows in a popover; it wins over `command`. */
  readonly popover?: ReadingPopover
}

export type StripItemSpecRef = {
  readonly scope?: 'app' | 'session'
  readonly pluginId: string
  readonly id: string
  readonly label: string
  readonly glyph?: string
  readonly group: StripItemEntry['group']
  readonly order: number
  readonly command?: string
}

export function stripItemKey(pluginId: string, itemId: string): `plugin:${string}` {
  return `plugin:${pluginId}.${itemId}`
}

/** The items the enabled plugins offer this renderer, in a stable order. */
export function listStripItemSpecs(manifests: readonly PluginManifest[], renderer: PluginRenderer, disabled: ReadonlySet<string>): StripItemSpecRef[] {
  return manifests
    .filter((manifest) => manifest.renderers.includes(renderer) && !disabled.has(manifest.id))
    .flatMap((manifest) =>
      (manifest.stripItems ?? []).map((spec) => ({
        pluginId: manifest.id,
        id: spec.id,
        label: spec.label,
        group: spec.group ?? 'settings',
        order: spec.order ?? 100,
        ...(spec.scope ? { scope: spec.scope } : {}),
        ...(spec.glyph ? { glyph: spec.glyph } : {}),
        ...(spec.command ? { command: spec.command } : {}),
      })),
    )
}

/** Readings keyed by `stripItemKey`; an item with none shows nothing. */
export function buildStripItemEntries(specs: readonly StripItemSpecRef[], readings: Readonly<Record<string, BarItemReading | undefined>>): StripItemEntry[] {
  return specs
    .flatMap((spec) => {
      const part = stripItemKey(spec.pluginId, spec.id)
      const reading = readings[part]
      if (!reading) return []
      return [
        {
          part,
          text: spec.glyph ? `${spec.glyph} ${reading.text}` : reading.text,
          tone: reading.tone ?? 'dim',
          group: spec.group,
          order: spec.order,
          ...(spec.command ? { command: spec.command } : {}),
          ...(reading.popover ? { popover: reading.popover } : {}),
        },
      ]
    })
    .sort((a, b) => a.order - b.order)
}

export function sameReading(a: BarItemReading | undefined, b: BarItemReading | undefined): boolean {
  return a === b || (a !== undefined && b !== undefined && a.text === b.text && a.tone === b.tone && JSON.stringify(a.popover) === JSON.stringify(b.popover))
}
