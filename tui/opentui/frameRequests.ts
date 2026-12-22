import { Renderable, RootRenderable } from '@opentui/core'

/** The parts of OpenTUI's renderables this file stands on. */
type SceneNode = {
  parent: SceneNode | null
  _ctx: { requestRender(): void }
  markDirty(): void
  requestRender(): void
  placeChild(...args: unknown[]): unknown
  remove(child: Renderable): void
}
const isRoot = (node: SceneNode) => (node as unknown) instanceof RootRenderable

let installed = false

/**
 * OpenTUI has no partial repaint, so a frame nobody needed costs as much as a real one. It asks for one
 * in three places where nothing on screen changed: after every React commit, for a renderable still
 * being built, and for one already taken off the screen. Every setter, `add` and `remove` asks for its
 * own frame, so here only a renderable that is on the screen is heard, and a commit is not.
 *
 * Whatever draws from something other than its renderables' props (a post-process painter, a frame
 * callback reading a ref) has to ask for its own frame when that changes: see `useFrameOnChange`.
 */
export function installFrameRequests() {
  if (installed) return
  installed = true
  const node = Renderable.prototype as unknown as SceneNode
  node.requestRender = function (this: SceneNode) {
    this.markDirty()
    // React's commit asks on the root, and nothing else does that matters: its children ask below.
    if (isRoot(this)) return
    let top: SceneNode = this
    while (top.parent) top = top.parent
    if (isRoot(top)) this._ctx.requestRender()
  }
  // A child put directly on the root, or taken off it.
  const { placeChild, remove } = node
  node.placeChild = function (this: SceneNode, ...args) {
    const placed = placeChild.apply(this, args)
    if (isRoot(this)) this._ctx.requestRender()
    return placed
  }
  node.remove = function (this: SceneNode, child) {
    remove.call(this, child)
    if (isRoot(this)) this._ctx.requestRender()
  }
}
