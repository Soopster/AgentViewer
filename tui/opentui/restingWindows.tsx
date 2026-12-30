/** @jsxImportSource @opentui/react */
// Plugin windows that are open but not on screen: behind another tab, or past what fits.
//
// They stay mounted so that coming back finds the place and the text left there. One nobody has typed
// or clicked in has neither, and costs 1-4MB for nothing: it is not built until it is first shown, and
// taken down when memory is short (memoryCeiling.ts). Shown again, it is built and reads its data again.
import { useLayoutEffect, useState, type ReactNode } from 'react'

/** What these show is a running process, an unsaved buffer or a page, whether or not anybody touched them here. */
const ALWAYS_KEPT = new Set(['terminal', 'editor', 'browser'])
const kindOf = (surface: string) => surface.split('#')[0]!

type Entry = { hidden: boolean; rest: () => void }
const entries = new Map<string, Entry>()
const used = new Set<string>()

/** Something was typed or pressed in it, so it may hold what only it knows. */
export const noteWindowUsed = (surface: string): void => {
  used.add(surface)
}

const resting = (surface: string, entry: Entry) => entry.hidden && !used.has(surface)
export const hasUnusedHiddenWindows = (): boolean => [...entries].some(([surface, entry]) => resting(surface, entry))
export function restHiddenWindows(): void {
  for (const [surface, entry] of [...entries]) if (resting(surface, entry)) entry.rest()
}

export function RestingWindow({ surface, visible, children }: { surface: string; visible: boolean; children: ReactNode }) {
  const [built, setBuilt] = useState(visible || used.has(surface) || ALWAYS_KEPT.has(kindOf(surface)))
  // Shown for the first time, or again: built in this same render, so that no frame is without it.
  if (visible && !built) setBuilt(true)
  useLayoutEffect(() => {
    if (!built || ALWAYS_KEPT.has(kindOf(surface))) return
    const entry: Entry = { hidden: !visible, rest: () => setBuilt(false) }
    entries.set(surface, entry)
    return () => {
      if (entries.get(surface) === entry) entries.delete(surface)
    }
  }, [surface, visible, built])
  useLayoutEffect(
    () => () => {
      used.delete(surface)
    },
    [surface],
  )
  return built ? children : null
}
