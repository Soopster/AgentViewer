// React side of the seen sink for viewers that show a fixed block of code (an
// expanded edit card, a selected diff): the block counts as read once it has
// stayed shown for the dwell. Renderer-neutral: the TUI and the Web both use it.
import { useEffect } from 'react'
import { CODE_SEEN_DWELL_MS, codeSeenRecording, isAbsolutePath, noteCodeSeen } from './sink'

/** The '+' lines of a unified diff, as they read in the file after it. */
export function addedLinesOfDiff(diff: string): string[] {
  const lines: string[] = []
  for (const line of diff.split('\n')) if (line.startsWith('+') && !line.startsWith('+++')) lines.push(line.slice(1))
  return lines
}

/** Lines of one file a viewer has on screen. */
export type SeenGroup = { file: string; lines: string[] }

/**
 * A diff row as the diff viewers draw it, structurally: a stacked row's added
 * line (`tone: 'addition'`, text without its '+'), a split row whose right side
 * is an addition, or a raw unified-diff line (text with its '+').
 */
export type SeenDiffRow = {
  filePath?: string
  tone?: string
  text?: string
  right?: { kind: string; text: string }
}

/** A unified diff's lines as rows, each carrying the file its `+++ b/` header names. */
export function rowsOfUnifiedDiff(lines: readonly string[]): SeenDiffRow[] {
  let filePath: string | undefined
  return lines.map((text) => {
    if (text.startsWith('diff --git ')) filePath = undefined
    else if (text.startsWith('+++ ')) {
      const target = text.slice(4).replace(/\t.*$/, '')
      filePath = target === '/dev/null' ? undefined : target.replace(/^b\//, '')
      return { text: '', filePath }
    }
    return { text, filePath }
  })
}

/** The added lines among `rows`, grouped by the file each row belongs to (`fallbackFile` when a row names none). */
export function addedLinesOfRows(rows: readonly SeenDiffRow[], fallbackFile?: string | null): SeenGroup[] {
  const byFile = new Map<string, string[]>()
  for (const row of rows) {
    const file = row.filePath ?? fallbackFile
    if (!file) continue
    let line: string | null = null
    if (row.right) line = row.right.kind === 'addition' ? row.right.text : null
    else if (row.tone === 'addition') line = row.text ?? null
    // A raw unified-diff line carries its '+'; a parsed context row's text has no prefix, so may start with '+' itself.
    else if ((row.tone === undefined || row.tone === 'meta') && row.text?.startsWith('+') && !row.text.startsWith('+++')) line = row.text.slice(1)
    if (line === null) continue
    let lines = byFile.get(file)
    if (!lines) byFile.set(file, (lines = []))
    lines.push(line)
  }
  return [...byFile].map(([file, lines]) => ({ file, lines }))
}

/**
 * Records `lines` of `file` as read after they stay shown for the dwell. Only
 * absolute paths are recorded: a relative one names no file without the
 * session's directory, and a guess would credit the wrong file.
 */
export function useCodeSeen(file: string | null | undefined, lines: string[] | null | undefined, shown: boolean): void {
  useCodeSeenGroups(file && lines ? [{ file, lines }] : [], shown)
}

/**
 * Records each group as read after the set stays shown for the dwell. With
 * `repoCwd`, a group's file may be relative to the top of the checkout holding
 * it (how a git diff names files); without it, only absolute paths count.
 */
export function useCodeSeenGroups(groups: readonly SeenGroup[], shown: boolean, repoCwd?: string | null): void {
  const usable = groups.filter((group) => group.lines.length > 0 && (repoCwd || isAbsolutePath(group.file)))
  const key =
    shown && usable.length ? JSON.stringify([repoCwd ?? '', usable.map(({ file, lines }) => [file, lines.length, lines[0], lines[lines.length - 1]])]) : null
  useEffect(() => {
    if (!key || !codeSeenRecording()) return undefined
    const pending = usable
    const timer = setTimeout(() => {
      for (const { file, lines } of pending) noteCodeSeen(file, lines, repoCwd ?? undefined)
    }, CODE_SEEN_DWELL_MS)
    return () => clearTimeout(timer)
    // Keyed on what is shown, not the arrays: a re-render showing the same lines must not restart the dwell.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}
