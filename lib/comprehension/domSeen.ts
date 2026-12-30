// Web diff views: which added lines are on screen, read off the DOM, so a diff
// a person scrolled through counts as read (Comprehension debt). Browser only;
// inert until the Comprehension plugin installs its sink.
//
// Two kinds of element are read as an added line:
//   - a Pierre content cell, `[data-line-type="change-addition"][data-line]`
//     (its gutter cell also carries the type, and is told apart by
//     `data-column-number`); Pierre draws into open shadow roots;
//   - any element a host marks `data-seen-added="<line text>"`, for diffs it
//     draws itself.
// The diff's own text says which file each line belongs to, so a visible line
// is credited to the files whose additions hold that text.
import { useEffect, useMemo, type RefObject } from 'react'
import { CODE_SEEN_DWELL_MS, codeSeenRecording, noteCodeSeen } from './sink'
import { addedLinesOfRows, rowsOfUnifiedDiff, type SeenGroup } from './useCodeSeen'

const PIERRE_ADDED = '[data-line-type="change-addition"][data-line]:not([data-column-number])'
const MARKED_ADDED = '[data-seen-added]'
const SAMPLE_MS = 1_000

/** Texts of the added lines wholly inside the viewport and `root`'s own box. */
export function visibleAddedTexts(root: Element): Set<string> {
  const view = root.getBoundingClientRect()
  const top = Math.max(view.top, 0)
  const bottom = Math.min(view.bottom, window.innerHeight)
  const texts = new Set<string>()
  if (bottom <= top) return texts
  const visit = (scope: Element | ShadowRoot) => {
    for (const element of scope.querySelectorAll(`${PIERRE_ADDED}, ${MARKED_ADDED}`)) {
      const box = element.getBoundingClientRect()
      if (box.height === 0 || box.top < top || box.bottom > bottom) continue
      const marked = element.getAttribute('data-seen-added')
      texts.add((marked ?? element.textContent ?? '').replace(/\n$/, ''))
    }
    for (const element of scope.querySelectorAll('*')) if (element.shadowRoot) visit(element.shadowRoot)
  }
  visit(root)
  return texts
}

/** The files' added lines that are among `texts`. */
export function seenGroupsFor(additions: readonly SeenGroup[], texts: ReadonlySet<string>): SeenGroup[] {
  if (texts.size === 0) return []
  return additions.map(({ file, lines }) => ({ file, lines: lines.filter((line) => texts.has(line)) })).filter((group) => group.lines.length > 0)
}

/**
 * While `active`, samples the added lines on screen in `rootRef` once a second;
 * a set that holds still for the dwell is recorded as read. `patch` is the
 * unified diff shown, naming files from the top of the checkout holding `repoCwd`
 * (`fallbackFile` for lines under no `+++` header, such as a lone hunk).
 */
export function useDomDiffSeen(
  rootRef: RefObject<Element | null>,
  patch: string | null | undefined,
  repoCwd: string | null | undefined,
  active: boolean,
  fallbackFile?: string | null,
): void {
  const additions = useMemo(() => (patch ? addedLinesOfRows(rowsOfUnifiedDiff(patch.split('\n')), fallbackFile) : []), [fallbackFile, patch])
  useEffect(() => {
    if (!active || !repoCwd || additions.length === 0 || typeof window === 'undefined') return undefined
    let last = ''
    let since = 0
    const recorded = new Set<string>()
    const sample = () => {
      const root = rootRef.current
      if (!root || document.visibilityState !== 'visible' || !codeSeenRecording()) {
        last = ''
        return
      }
      const groups = seenGroupsFor(additions, visibleAddedTexts(root))
      const key = JSON.stringify(groups)
      if (key !== last) {
        last = key
        since = Date.now()
        return
      }
      if (!groups.length || recorded.has(key) || Date.now() - since < CODE_SEEN_DWELL_MS) return
      recorded.add(key)
      for (const { file, lines } of groups) noteCodeSeen(file, lines, repoCwd)
    }
    const timer = setInterval(sample, SAMPLE_MS)
    return () => clearInterval(timer)
  }, [active, additions, repoCwd, rootRef])
}
