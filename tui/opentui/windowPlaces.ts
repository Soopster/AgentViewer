import type { WorkspaceRuntime } from './spacesStore'
import { computeWindowSplitTree, reconcileWindowSplitTree, validWindowSplitTree } from './windowSplitTree'
import type { OverviewWindow } from './workspaceOverviewData'

/** Where a window was on the screen, as shares of the window area. */
export type WindowPlace = { key: string; left: number; top: number; right: number; bottom: number }
export const WINDOW_PLACES = 'windowOverviewPlaces'

/** One above the other, each as tall as what it has to say: `weigh` is its share of the lines. */
export function stackedPlaces(places: readonly WindowPlace[], weigh: (key: string) => number): WindowPlace[] {
  const total = places.reduce((sum, place) => sum + weigh(place.key), 0)
  let top = 0
  return places.map(({ key }) => {
    const bottom = top + weigh(key) / total
    const place = { key, left: 0, top, right: 1, bottom }
    top = bottom
    return place
  })
}

/** Columns drawn when neither the screen nor a saved layout says where windows go. */
const GUESSED = 3

/**
 * Where a workspace's windows are: as last seen, else as its saved layout will draw them, else side by side.
 * A window in none of these (hidden, or too many to fit) is left out.
 */
export function windowPlaces(runtime: WorkspaceRuntime, windows: readonly OverviewWindow[]): WindowPlace[] {
  const values: Record<string, unknown> = { ...runtime.snapshot(), ...Object.fromEntries(runtime.values) }
  const open = new Set(windows.map((window) => window.key))
  const seen = ((values[WINDOW_PLACES] ?? []) as WindowPlace[]).filter((place) => open.has(place.key))
  if (seen.length) return seen
  const panes = ((values.splitPinnedKeys ?? []) as string[]).slice(0, Number(values.splitPaneCount ?? 0)).filter((key) => open.has(key))
  const saved = values.windowSplitTree
  if (panes.length && validWindowSplitTree(saved) && saved.primary === false) {
    const none = { paneWidth: 0, paneRows: 0, readerWidth: 0, readerRows: 0 }
    const { rects } = computeWindowSplitTree(reconcileWindowSplitTree(saved, panes), 1000, 1000, none)
    return [...rects].flatMap(([slot, rect]) =>
      panes[slot]
        ? [{ key: panes[slot], left: rect.x / 1000, top: rect.y / 1000, right: (rect.x + rect.width) / 1000, bottom: (rect.y + rect.height) / 1000 }]
        : [],
    )
  }
  const columns = (panes.length ? panes : windows.filter((window) => !window.hidden).map((window) => window.key)).slice(0, GUESSED)
  return columns.map((key, at) => ({ key, left: at / columns.length, top: 0, right: (at + 1) / columns.length, bottom: 1 }))
}
