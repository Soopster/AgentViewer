import type { MouseEvent, MousePointerStyle, Renderable, RenderContext } from '@opentui/core'

// Mouse events bubble. A close button inside a draggable tab owns its own cursor.
const handled = new WeakSet<MouseEvent>()
const owners = new WeakMap<RenderContext, { node: Renderable; style: MousePointerStyle }>()
function release(this: Renderable) {
  if (owners.get(this.ctx)?.node !== this) return
  owners.delete(this.ctx)
  this.off('destroyed', release)
  this.ctx.setMousePointer('default')
}

function pointer(shape: MousePointerStyle) {
  return (event: MouseEvent) => {
    const node = event.currentTarget
    if (!node || handled.has(event)) return
    const { ctx } = node
    if (event.type === 'out' || event.type === 'drag-end') {
      release.call(node)
      return
    }
    if (event.type !== 'over' && event.type !== 'move' && !(shape === 'grab' && event.type === 'drag')) return
    handled.add(event)
    const previous = owners.get(ctx)
    const style = event.type === 'drag' ? 'grabbing' : shape
    if (previous?.node === node && previous.style === style) return
    if (previous?.node !== node) {
      previous?.node.off('destroyed', release)
      node.once('destroyed', release)
    }
    owners.set(ctx, { node, style })
    ctx.setMousePointer(style)
  }
}

export const textPointer = pointer('text')
export const resizePointer = pointer('se-resize')
export const actionPointer = pointer('pointer')
export const grabPointer = pointer('grab')
export const cellPointer = pointer('cell')
