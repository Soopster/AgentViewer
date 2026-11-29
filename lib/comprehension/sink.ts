// Where "a person had these lines on screen" goes. Browser-safe and inert until
// the Comprehension plugin's application module installs a sink for its
// renderer (in process for the TUI, a POST for the Web), so a viewer can report
// what it shows without knowing whether anything records it.

export type CodeSeenSink = (file: string, lines: string[]) => void

let sink: CodeSeenSink | null = null

/** Installs the renderer's sink; returns the release that removes it. */
export function setCodeSeenSink(next: CodeSeenSink): () => void {
  sink = next
  return () => { if (sink === next) sink = null }
}

export function codeSeenRecording(): boolean {
  return sink !== null
}

/** Lines of an absolute `file` stayed on screen long enough to have been read. */
export function noteCodeSeen(file: string, lines: string[]): void {
  if (!sink || !file || lines.length === 0) return
  try { sink(file, lines) } catch { /* recording must never break a viewer */ }
}

/** How long a view must stay put before its lines count as read. */
export const CODE_SEEN_DWELL_MS = 1_500
