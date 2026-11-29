// React side of the seen sink for viewers that show a fixed block of code (an
// expanded edit card, a selected diff): the block counts as read once it has
// stayed shown for the dwell. Renderer-neutral: the TUI and the Web both use it.
import { useEffect } from 'react'
import { CODE_SEEN_DWELL_MS, codeSeenRecording, noteCodeSeen } from './sink'

/** The '+' lines of a unified diff, as they read in the file after it. */
export function addedLinesOfDiff(diff: string): string[] {
  const lines: string[] = []
  for (const line of diff.split('\n')) if (line.startsWith('+') && !line.startsWith('+++')) lines.push(line.slice(1))
  return lines
}

/**
 * Records `lines` of `file` as read after they stay shown for the dwell. Only
 * absolute paths are recorded: a relative one names no file without the
 * session's directory, and a guess would credit the wrong file.
 */
export function useCodeSeen(file: string | null | undefined, lines: string[] | null | undefined, shown: boolean): void {
  const key = shown && file && lines?.length ? `${file}\0${lines.length}\0${lines[0]}\0${lines[lines.length - 1]}` : null
  useEffect(() => {
    if (!key || !file || !lines || !isAbsolutePath(file) || !codeSeenRecording()) return undefined
    const timer = setTimeout(() => noteCodeSeen(file, lines), CODE_SEEN_DWELL_MS)
    return () => clearTimeout(timer)
    // Keyed on the block's identity, not the array's: a re-render with the same block must not restart the dwell.
  }, [key])
}

function isAbsolutePath(file: string): boolean {
  return file.startsWith('/') || /^[A-Za-z]:[\\/]/.test(file)
}
