// Where "a person had these lines on screen" goes. Browser-safe and inert until
// the Comprehension plugin's application module installs a sink for its
// renderer (in process for the TUI, a POST for the Web), so a viewer can report
// what it shows without knowing whether anything records it.

/**
 * `file` is absolute, or (with `repoCwd`) relative to the top of the checkout
 * holding `repoCwd` — the form a git diff names its files in.
 */
export type CodeSeenSink = (file: string, lines: string[], repoCwd?: string) => void

let sink: CodeSeenSink | null = null

/** Installs the renderer's sink; returns the release that removes it. */
export function setCodeSeenSink(next: CodeSeenSink): () => void {
  sink = next
  return () => {
    if (sink === next) sink = null
  }
}

export function codeSeenRecording(): boolean {
  return sink !== null
}

/** Lines of `file` stayed on screen long enough to have been read. See `CodeSeenSink` for the path forms. */
export function noteCodeSeen(file: string, lines: string[], repoCwd?: string): void {
  if (!sink || !file || lines.length === 0) return
  if (!repoCwd && !isAbsolutePath(file)) return
  try {
    sink(file, lines, repoCwd)
  } catch {
    /* recording must never break a viewer */
  }
}

export function isAbsolutePath(file: string): boolean {
  return file.startsWith('/') || /^[A-Za-z]:[\\/]/.test(file)
}

/** How long a view must stay put before its lines count as read. */
export const CODE_SEEN_DWELL_MS = 1_500
