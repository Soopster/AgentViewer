// Comprehension debt: how much of the code agents wrote has a person actually
// looked at. A line is "seen" when it stayed on screen in a place a person
// reads code — the editor's viewport, a diff they selected, an edit card they
// opened — and seen-ness is keyed by the line's text, like provenance, so it
// survives the line moving and is lost when the line is rewritten.
//
// Pure and browser-safe: the views import the grouping and the labels.

export type ComprehensionRun = { start: number; end: number }

export type FileComprehension = {
  path: string
  /** Lines in the file today that an agent edit owns (and say something). */
  agentLines: number
  /** Of those, the ones no person has had on screen. */
  unseenLines: number
  /** The first few unseen runs, 0-based inclusive, longest first. */
  unseenRuns: ComprehensionRun[]
  newestAgentEditAt: number | null
  topProvider: string | null
}

export type ComprehensionReport = {
  repoRoot: string
  generatedAt: number
  files: FileComprehension[]
  totals: { agentLines: number; unseenLines: number; files: number; filesFullyUnseen: number }
  /** How many seen line records the store holds for this repository. */
  seenRecords: number
}

const MIN_TRACKED_CHARS = 4
const RUNS_KEPT = 5

/** A line worth counting: blank lines and lone braces are nobody's comprehension. */
export function isTrackedLine(line: string): boolean {
  const trimmed = line.trim()
  return trimmed.length >= MIN_TRACKED_CHARS && /[A-Za-z0-9]/.test(trimmed)
}

/** A short, stable hash of a line's trimmed text (two 32-bit FNV-1a passes), the same in Node and the browser. */
export function lineHash(line: string): string {
  const text = line.trim()
  let a = 0x811c9dc5
  let b = 0x01000193 ^ text.length
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 0x01000193)
    b = Math.imul(b ^ code, 0x5bd1e995) ^ (b >>> 15)
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

/**
 * One file's comprehension. `owners[i]` is the index of the edit that owns line
 * i, or -1 (written by a person, or before the index); `seen` holds the hashes
 * of lines a person has had on screen in this file.
 */
export function fileComprehension(
  path: string,
  lines: string[],
  owners: number[],
  ownerInfo: (index: number) => { timestampMs: number | null; provider: string },
  seen: ReadonlySet<string>,
): FileComprehension {
  let agentLines = 0
  let unseenLines = 0
  let newest: number | null = null
  const providers = new Map<string, number>()
  const runs: ComprehensionRun[] = []
  // A run is unseen tracked lines with nothing seen or human-written between
  // them; blank and untracked agent lines inside it neither break nor end it.
  let runStart = -1
  let runEnd = -1
  const closeRun = () => {
    if (runStart >= 0) runs.push({ start: runStart, end: runEnd })
    runStart = -1
  }
  for (let i = 0; i < lines.length; i++) {
    const owner = owners[i] ?? -1
    if (owner < 0) {
      closeRun()
      continue
    }
    if (!isTrackedLine(lines[i])) continue
    agentLines++
    const info = ownerInfo(owner)
    if (info.timestampMs !== null && (newest === null || info.timestampMs > newest)) newest = info.timestampMs
    providers.set(info.provider, (providers.get(info.provider) ?? 0) + 1)
    if (seen.has(lineHash(lines[i]))) {
      closeRun()
      continue
    }
    unseenLines++
    if (runStart < 0) runStart = i
    runEnd = i
  }
  closeRun()
  let topProvider: string | null = null
  let best = -1
  for (const [provider, count] of providers)
    if (count > best) {
      best = count
      topProvider = provider
    }
  return {
    path,
    agentLines,
    unseenLines,
    unseenRuns: runs.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start).slice(0, RUNS_KEPT),
    newestAgentEditAt: newest,
    topProvider,
  }
}

export function unseenShare(unseen: number, total: number): string {
  if (total <= 0) return '—'
  return `${Math.round((unseen / total) * 100)}%`
}

export type ComprehensionGroup = { key: string; files: number; agentLines: number; unseenLines: number }

/** Files grouped by their first `depth` directories, most unseen first. */
export function groupComprehension(files: FileComprehension[], depth: number): ComprehensionGroup[] {
  const groups = new Map<string, ComprehensionGroup>()
  for (const file of files) {
    const parts = file.path.split('/')
    const key = parts.length > 1 ? parts.slice(0, Math.min(Math.max(depth, 1), parts.length - 1)).join('/') + '/' : '(root)'
    const group = groups.get(key) ?? { key, files: 0, agentLines: 0, unseenLines: 0 }
    group.files++
    group.agentLines += file.agentLines
    group.unseenLines += file.unseenLines
    groups.set(key, group)
  }
  return [...groups.values()].sort((a, b) => b.unseenLines - a.unseenLines || a.key.localeCompare(b.key))
}
