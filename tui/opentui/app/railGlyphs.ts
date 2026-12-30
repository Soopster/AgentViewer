import type { ViewIconSet, ViewSpec } from '../../viewSpec'
import { tuiGlyph, tuiIcon } from '../icons'

export type RailGlyphs = Pick<
  ViewSpec,
  'railSelectedMarker' | 'railActivityGlyphs' | 'railPinGlyphs' | 'railSettledMarker' | 'railFoldMarkers' | 'dateLabels' | 'railSnoozeMarker'
>

const cache = new WeakMap<ViewSpec, RailGlyphs>()
/** The rail's slice of a spec, one object per spec so the row builder's dependencies hold. */
export function railGlyphsOf(spec: ViewSpec): RailGlyphs {
  let glyphs = cache.get(spec)
  if (!glyphs) {
    glyphs = {
      railSelectedMarker: spec.railSelectedMarker,
      railActivityGlyphs: spec.railActivityGlyphs,
      railPinGlyphs: spec.railPinGlyphs,
      railSettledMarker: spec.railSettledMarker,
      railFoldMarkers: spec.railFoldMarkers,
      dateLabels: spec.dateLabels,
      railSnoozeMarker: spec.railSnoozeMarker,
    }
    cache.set(spec, glyphs)
  }
  return glyphs
}

export const DEFAULT_RAIL_GLYPHS: RailGlyphs = {
  railSelectedMarker: '▎',
  railActivityGlyphs: 'default',
  railPinGlyphs: 'stars',
  railSettledMarker: '✓',
  railFoldMarkers: 'triangles',
  dateLabels: 'words',
  railSnoozeMarker: 'z',
}

type Activity = 'needs-input' | 'running' | 'waiting' | 'recent'
const ACTIVITY_SETS = {
  plain: { 'needs-input': '!', running: '●', waiting: '~', recent: '·' },
  bright: { 'needs-input': '▲', running: '◉', waiting: '◐', recent: '·' },
} as const
const ICON_NAMES = { 'needs-input': ['attention', '⚠'], running: ['updated', '●'], waiting: ['waiting', '◌'] } as const

/** An activity mark: the view's own set when it chose one, else the icon set's. */
export function railActivityGlyph(kind: Activity, iconSet: ViewIconSet | undefined, glyphs: RailGlyphs): string {
  if (glyphs.railActivityGlyphs !== 'default') return tuiGlyph(iconSet, ACTIVITY_SETS[glyphs.railActivityGlyphs][kind])
  if (kind === 'recent') return '·'
  const [name, fallback] = ICON_NAMES[kind]
  return tuiIcon(iconSet, name, fallback)
}

export function railPinGlyph(pinned: boolean, iconSet: ViewIconSet | undefined, glyphs: RailGlyphs): string {
  if (glyphs.railPinGlyphs === 'dots') return tuiGlyph(iconSet, pinned ? '●' : '○')
  if (glyphs.railPinGlyphs === 'diamonds') return tuiGlyph(iconSet, pinned ? '◆' : '◇')
  return pinned ? tuiIcon(iconSet, 'pin', '★') : tuiIcon(iconSet, 'pin-outline', '☆')
}

export function railSettledGlyph(iconSet: ViewIconSet | undefined, glyphs: RailGlyphs): string {
  return glyphs.railSettledMarker !== '✓' ? tuiGlyph(iconSet, glyphs.railSettledMarker) : tuiIcon(iconSet, 'success', '✓')
}

/** A fold mark: the view's own when it chose one, else the icon set's (`fallback` is its glyph, e.g. a dropdown icon). */
export function railFoldGlyph(collapsed: boolean, iconSet: ViewIconSet | undefined, glyphs: RailGlyphs): string {
  if (glyphs.railFoldMarkers === 'chevrons') return collapsed ? tuiIcon(iconSet, 'tree-closed', '›') : tuiIcon(iconSet, 'chevron-down', 'v')
  if (glyphs.railFoldMarkers === 'signs') return collapsed ? '+' : '-'
  return collapsed ? tuiIcon(iconSet, 'prompt', '▸') : tuiIcon(iconSet, 'dropdown', '▾')
}

const SHORT_DATES: Record<string, string> = { Today: 'Tdy', Yesterday: 'Yda', 'This week': 'Wk', 'Last week': 'Lwk', 'This month': 'Mo', Older: 'Old' }
/** A date group's name as the view spells it; a project or any other heading passes through. */
export function railDateLabel(label: string, glyphs: RailGlyphs): string {
  if (glyphs.dateLabels === 'upper') return label in SHORT_DATES ? label.toUpperCase() : label
  if (glyphs.dateLabels === 'short') return SHORT_DATES[label] ?? label
  return label
}
