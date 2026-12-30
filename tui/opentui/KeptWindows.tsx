/** @jsxImportSource @opentui/react */
import { BoxRenderable, type BoxOptions, type Renderable, type RenderContext } from '@opentui/core'
import { extend } from '@opentui/react'
import { Activity, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { PREPARED_TRANSCRIPTS } from './buildId'
import { useDistinctState } from './useDistinctState'

/**
 * The windows on screen, and the last few tabs that left it, mounted but hidden.
 *
 * Going to another session used to destroy every card of the one left, and going back to build them
 * all again. Hidden, a transcript keeps its cards and its reading position and has no effects: it
 * polls nothing and holds no lease on its session, exactly as if it were unmounted. Its element is
 * the one it was last drawn with, so the workspace's renders pass it by.
 *
 * A hidden transcript is still in memory. Together they hold at most `KEEP_WINDOW_BYTES` of it, and it stays
 * in the transcript cache meanwhile, so nothing is read again on the way back.
 *
 * `scope` is all that a hidden one would not be told of (size, theme, view): a new one drops them.
 */
export const KEEP_WINDOWS = PREPARED_TRANSCRIPTS ? 0 : 6
export const KEEP_WINDOW_MS = 120_000
export const KEEP_WINDOW_BYTES = 8 * 1024 * 1024

export type KeptWindow = {
  key: string
  element: ReactNode
  /** Worth keeping once it is off the screen. */
  keep: boolean
  /** Holds its transcript in the cache until released. */
  hold: () => () => void
}
type HiddenWindow = KeptWindow & { bytes: number }

export function KeptWindows({
  windows,
  scope,
  bytesOf,
  returnable,
  limit = KEEP_WINDOWS,
  keepMs = KEEP_WINDOW_MS,
}: {
  windows: KeptWindow[]
  scope: string
  /** What the transcript of a window that is leaving holds. */
  bytesOf: (key: string) => number
  /** Whether it is still a tab: the sessions passed while browsing, and closed tabs, are not kept. */
  returnable: (key: string) => boolean
  limit?: number
  keepMs?: number
}) {
  // What the last commit had on screen, and hidden, most recently left first.
  const last = useRef<{ scope: string; shown: KeptWindow[]; hidden: HiddenWindow[] }>({ scope, shown: [], hidden: [] })
  const [expired, setExpired] = useDistinctState(0)
  const onScreen = new Set(windows.map((window) => window.key))
  const left = last.current.shown.filter((window) => window.keep && !onScreen.has(window.key))
  const hidden: HiddenWindow[] = []
  if (last.current.scope === scope) {
    let room = KEEP_WINDOW_BYTES
    for (const window of [...left.map((window) => ({ ...window, bytes: bytesOf(window.key) })), ...last.current.hidden]) {
      if (hidden.length >= limit || onScreen.has(window.key) || !returnable(window.key) || window.bytes > room) continue
      room -= window.bytes
      hidden.push(window)
    }
  }
  const signature = hidden.map((window) => window.key).join('\n')
  const holds = useRef(new Map<string, () => void>())
  useLayoutEffect(() => {
    last.current = { scope, shown: windows, hidden }
    // Before the window's own effects let go of it, and below, after they have it back.
    for (const window of hidden) if (!holds.current.has(window.key)) holds.current.set(window.key, window.hold())
  })
  useEffect(() => {
    for (const [key, release] of holds.current)
      if (!last.current.hidden.some((window) => window.key === key)) {
        holds.current.delete(key)
        release()
      }
  })
  useEffect(
    () => () => {
      for (const release of holds.current.values()) release()
      holds.current.clear()
      // Its workspace was left: that keeps what is on screen, not these as well.
      last.current = { ...last.current, hidden: [] }
      setExpired((count) => count + 1)
    },
    [setExpired],
  )
  useEffect(() => {
    if (!signature) return
    const timer = setTimeout(() => {
      last.current = { ...last.current, hidden: [] }
      setExpired((count) => count + 1)
    }, keepMs)
    return () => clearTimeout(timer)
  }, [signature, keepMs, setExpired])
  void expired
  // In an order that does not change as they come and go, so none is moved.
  return [...windows.map((window) => ({ ...window, shown: true })), ...hidden.map((window) => ({ ...window, shown: false }))]
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map(({ key, element, shown }) => (
      <Activity key={key} mode={shown ? 'visible' : 'hidden'}>
        {element}
      </Activity>
    ))
}

/** One window's place. Hidden, a lookup by id does not find a way into it, nor does the keyboard stay there. */
export class WindowSlot extends BoxRenderable {
  private active = true
  private isPlaced = true

  constructor(ctx: RenderContext, options: BoxOptions & { placed?: boolean }) {
    super(ctx, options)
    this.placed = options.placed ?? true
  }

  /** The layout's own say: false while another window is zoomed over this one. `visible` is React's, for a kept one. */
  set placed(value: boolean) {
    this.isPlaced = value
    this.show()
  }

  override get visible(): boolean {
    return super.visible
  }
  override set visible(value: boolean) {
    this.active = value
    this.show()
  }

  private show(): void {
    const value = this.active && this.isPlaced
    if (value === super.visible) return
    if (!value) {
      const focused = this.ctx.currentFocusedRenderable
      for (let at: Renderable | null = focused; at; at = at.parent)
        if (at === this) {
          focused!.blur()
          break
        }
    }
    super.visible = value
  }

  override findDescendantById(id: string): Renderable | undefined {
    return this.active ? super.findDescendantById(id) : undefined
  }
}

declare module '@opentui/react' {
  interface OpenTUIComponents {
    'window-slot': typeof WindowSlot
  }
}
extend({ 'window-slot': WindowSlot })
