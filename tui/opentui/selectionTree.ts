import type { BaseRenderable } from '@opentui/core'

export type SelectionColors = {
  selectionBg: string
  selectionFg: string
}

type SelectionColorTarget = BaseRenderable & {
  selectionBg?: string
  selectionFg?: string
}

// Setting a colour repaints the selection, so a part that has it is left alone.
const applied = new WeakMap<BaseRenderable, string>()

export function applySelectionColorsToTree(root: BaseRenderable | null, colors: SelectionColors): void {
  if (!root) return
  const wanted = `${colors.selectionBg} ${colors.selectionFg}`
  const stack: BaseRenderable[] = [root]
  while (stack.length > 0) {
    const node = stack.pop()
    if (!node) continue
    if ('selectionBg' in node && applied.get(node) !== wanted) {
      applied.set(node, wanted)
      const target = node as SelectionColorTarget
      target.selectionBg = colors.selectionBg
      target.selectionFg = colors.selectionFg
    }
    for (const child of node.getChildren()) {
      stack.push(child)
    }
  }
}

