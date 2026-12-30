/** @jsxImportSource @opentui/react */
import { BoxRenderable, type BoxOptions, type Renderable, type RenderContext } from '@opentui/core'
import { extend, useTerminalDimensions } from '@opentui/react'
import { Activity, memo, useEffect, useState, type ReactNode } from 'react'
import { WorkspaceContext, WorkspaceVisitContext, type WorkspaceContextValue } from './workspaceContext'

/**
 * The workspace on screen, and the one just left, mounted but hidden.
 *
 * A switch used to throw one workspace away and build the other, every rail row and transcript card of it, though
 * nothing in it had changed since it was last on screen. Hidden, its effects are off (no keys, polls or
 * subscriptions, as if it were unmounted) and going back only has to show it and turn them on again.
 *
 * It holds renderables, so there is one, and it goes when it has not been wanted for a while. A terminal resize
 * drops it as well: what is hidden is not told of one. One left with a menu open or a reply streaming
 * (`runtime.passing`) is built again on return, as all of them used to be.
 */
export const KEEP_WORKSPACE_MS = 120_000

type Entry = { id: string; key: number; visit: number; value: WorkspaceContextValue; width: number; height: number }
let keys = 0

export function KeptWorkspaces({
  id,
  value,
  children,
  keepMs = KEEP_WORKSPACE_MS,
}: {
  id: string
  value: WorkspaceContextValue
  /** One element for every workspace; a new one here renders the hidden workspace too. */
  children: ReactNode
  keepMs?: number
}) {
  const { width, height } = useTerminalDimensions()
  const [kept, setKept] = useState<Entry[]>([])
  let entries = kept
  const [shown, left] = kept
  if (!shown || shown.id !== id || shown.value !== value || shown.width !== width || shown.height !== height) {
    const last = kept.find((entry) => entry.id === id)
    const same = last && (last === shown || (last.width === width && last.height === height && !last.value.runtime.passing())) ? last : null
    entries = [
      { id, key: same?.key ?? ++keys, visit: same ? same.visit + (same === shown ? 0 : 1) : 0, value, width, height },
      ...kept.filter((entry) => entry.id !== id && entry.width === width && entry.height === height),
    ].slice(0, 2)
    setKept(entries)
  } else if (left?.value.runtime.disposed) setKept((entries = [shown]))
  useEffect(() => {
    if (!left) return
    const timer = setTimeout(() => setKept(([current]) => (current ? [current] : [])), keepMs)
    return () => clearTimeout(timer)
  }, [left, keepMs])
  // In an order that does not change with the switch, so neither tree is moved.
  return [...entries]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((entry) => (
      <Activity key={entry.key} mode={entry.id === id ? 'visible' : 'hidden'}>
        <Workspace value={entry.value} visit={entry.visit}>
          {children}
        </Workspace>
      </Activity>
    ))
}

const Workspace = memo(function Workspace({ value, visit, children }: { value: WorkspaceContextValue; visit: number; children: ReactNode }) {
  return (
    <WorkspaceContext.Provider value={value}>
      <WorkspaceVisitContext.Provider value={visit}>
        <workspace-frame width="100%" height="100%" flexShrink={0}>
          {children}
        </workspace-frame>
      </WorkspaceVisitContext.Provider>
    </WorkspaceContext.Provider>
  )
})

/** One workspace's tree. Hidden, nothing finds a way into it: not the keyboard focus, and not a lookup by id. */
export class WorkspaceFrame extends BoxRenderable {
  /** What had the keyboard when it was hidden, or asked for it since. */
  private focusWithin: Renderable | null = null

  constructor(ctx: RenderContext, options: BoxOptions) {
    super(ctx, options)
    this.ctx.on('focused_renderable', this.keepFocusOut)
  }

  // Both workspaces have a `transcript-scroll`; only the one on screen is the answer.
  override findDescendantById(id: string): Renderable | undefined {
    return this.visible ? super.findDescendantById(id) : undefined
  }

  override get visible(): boolean {
    return super.visible
  }
  override set visible(value: boolean) {
    if (value === super.visible) return
    if (value) {
      // It may be shown before the other is hidden, whose focus would then be gone when it looks for it.
      for (const other of this.parent?.getChildren() ?? []) if (other !== this && other instanceof WorkspaceFrame) other.releaseFocus()
      super.visible = true
      const focus = this.focusWithin
      this.focusWithin = null
      if (focus && !focus.isDestroyed) focus.focus()
    } else {
      this.releaseFocus()
      super.visible = false
    }
  }

  private releaseFocus(): void {
    const focused = this.ctx.currentFocusedRenderable
    if (!focused || !this.holds(focused)) return
    this.focusWithin = focused
    focused.blur()
  }

  private holds(node: Renderable): boolean {
    for (let at: Renderable | null = node; at; at = at.parent) if (at === this) return true
    return false
  }

  // A turn can finish in a hidden workspace and hand its composer the focus. It gets it when it is shown.
  private keepFocusOut = (focused: Renderable | null, previous: Renderable | null): void => {
    if (this.visible || !focused || !this.holds(focused)) return
    this.focusWithin = focused
    if (previous && !previous.isDestroyed) previous.focus()
    else focused.blur()
  }

  protected override destroySelf(): void {
    this.ctx.off('focused_renderable', this.keepFocusOut)
    super.destroySelf()
  }
}

declare module '@opentui/react' {
  interface OpenTUIComponents {
    'workspace-frame': typeof WorkspaceFrame
  }
}
extend({ 'workspace-frame': WorkspaceFrame })
