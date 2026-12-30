// Finding where an overlay view drew its frame, so the host can put the `⧉ window` button on it.
// The view is a plugin and decides its own rectangle; the host only reads the result.

export type DetachAnchor = { left: number; top: number; width: number }

type Measured = {
  x: number
  y: number
  width: number
  height: number
  border?: boolean | readonly string[]
  getChildren?: () => Measured[]
  findDescendantById?: (id: string) => unknown
}

/** The popover's own button id (`PopoverDetachButton`); a view that drew one needs no second. */
export const DETACH_BUTTON_ID = 'popover-detach'
/** The host's own button is not a view's: finding it must not hide it. */
export const AUTO_DETACH_BUTTON_ID = 'popover-detach-auto'

const DETACH_SEARCH_DEPTH = 5
function hasDetachButton(node: Measured, depth: number): boolean {
  if ((node as { id?: string }).id === DETACH_BUTTON_ID) return true
  return depth > 0 && (node.getChildren?.() ?? []).some((child) => hasDetachButton(child, depth - 1))
}

/**
 * The host's wrapper holds the view's root as its first child. A fallback button needs a top border,
 * including on a frame that spans the screen. A view that already carries a button supplies its own.
 */
export function readOverlayDetachAnchor(wrapper: unknown): DetachAnchor | null {
  const box = wrapper as Measured | null
  const root = box?.getChildren?.()[0]
  if (!box || !root || root.width <= 0 || root.height <= 0) return null
  const hasTopBorder = root.border === true || (Array.isArray(root.border) && root.border.includes('top'))
  if (!hasTopBorder) return null
  // A view's own button sits on its frame. A whole-subtree walk of an editor or diff, polled, is not free.
  if (hasDetachButton(root, DETACH_SEARCH_DEPTH)) return null
  // Measured on screen, drawn relative to the wrapper: where the wrapper itself sits (below a header, say) must not shift it.
  return { left: Math.max(0, Math.round(root.x - box.x)), top: Math.max(0, Math.round(root.y - box.y)), width: Math.round(root.width) }
}
