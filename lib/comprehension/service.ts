// Server half of comprehension debt: the seen store, and the report that sets
// it against which lines agents own today (Cost of code's attribution).
//
// The store is one append-only JSONL file (.brumby-data/comprehension/
// seen.jsonl) shared by the TUI and the daemon: each line is
// { r: repoRoot, f: path in the checkout, h: [line hashes], t }. Appends are
// small single writes; a reader picks up other processes' appends by reading
// from the offset it last stopped at.
//
// Node only.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { attributeFileLines } from '../provenance'
import { checkoutOf, readRepoEditedFiles } from '../lineCost/service'
import { fileComprehension, isTrackedLine, lineHash, type ComprehensionReport } from './model'

const STORE_DIR = path.join('.brumby-data', 'comprehension')
const STORE_FILE = 'seen.jsonl'
/** A single note never records more than this many lines (a whole huge file scrolled past). */
const MAX_LINES_PER_NOTE = 20_000

type SeenState = { file: string; offset: number; repos: Map<string, Map<string, Set<string>>>; records: Map<string, number> }

declare global {
  // eslint-disable-next-line no-var
  var __brumbySeen: SeenState | undefined
}

function storeFile(): string {
  return path.resolve(/* turbopackIgnore: true */ process.cwd(), STORE_DIR, STORE_FILE)
}

function seenState(): SeenState {
  const file = storeFile()
  // A process that changed directory (smokes) starts over against the new store.
  if (!globalThis.__brumbySeen || globalThis.__brumbySeen.file !== file) {
    globalThis.__brumbySeen = { file, offset: 0, repos: new Map(), records: new Map() }
  }
  return globalThis.__brumbySeen
}

function remember(state: SeenState, repo: string, file: string, hashes: string[]): string[] {
  let files = state.repos.get(repo)
  if (!files) state.repos.set(repo, (files = new Map()))
  let set = files.get(file)
  if (!set) files.set(file, (set = new Set()))
  const added: string[] = []
  for (const hash of hashes)
    if (!set.has(hash)) {
      set.add(hash)
      added.push(hash)
    }
  if (added.length) state.records.set(repo, (state.records.get(repo) ?? 0) + added.length)
  return added
}

/** Read whatever other processes appended since this one last looked. */
async function catchUp(state: SeenState): Promise<void> {
  let handle: fs.FileHandle | null = null
  try {
    handle = await fs.open(state.file, 'r')
    const { size } = await handle.stat()
    if (size < state.offset) {
      state.offset = 0
      state.repos.clear()
      state.records.clear()
    }
    if (size === state.offset) return
    const buffer = Buffer.alloc(size - state.offset)
    await handle.read(buffer, 0, buffer.length, state.offset)
    const text = buffer.toString('utf-8')
    // Only whole lines: a write in progress is read on the next pass.
    const end = text.lastIndexOf('\n')
    if (end < 0) return
    for (const line of text.slice(0, end).split('\n')) {
      if (!line) continue
      try {
        const entry = JSON.parse(line) as { r?: unknown; f?: unknown; h?: unknown }
        if (typeof entry.r === 'string' && typeof entry.f === 'string' && Array.isArray(entry.h)) {
          remember(
            state,
            entry.r,
            entry.f,
            entry.h.filter((hash): hash is string => typeof hash === 'string'),
          )
        }
      } catch {
        // A torn line costs that note, not the store.
      }
    }
    state.offset += Buffer.byteLength(text.slice(0, end + 1), 'utf-8')
  } catch {
    // No store yet.
  } finally {
    await handle?.close()
  }
}

/**
 * A person had these lines of `file` on screen. `file` is absolute, or relative
 * to the top of the checkout holding `repoCwd`. Lines are matched by text, so
 * pass them as shown; untracked lines (blank, braces) are ignored. Returns how
 * many lines were new to the store.
 */
export async function noteCodeSeen(file: string, lines: string[], repoCwd?: string): Promise<number> {
  if (lines.length === 0) return 0
  if (!path.isAbsolute(file)) {
    // A diff's path: relative to the top of the checkout holding repoCwd.
    if (!repoCwd) return 0
    const top = await checkoutOf(path.resolve(repoCwd))
    if (!top) return 0
    file = path.join(top.toplevel, file)
  }
  const checkout = await checkoutOf(path.dirname(file))
  if (!checkout) return 0
  const rel = path.relative(checkout.toplevel, file).split(path.sep).join('/')
  if (!rel || rel.startsWith('..')) return 0
  const state = seenState()
  await catchUp(state)
  const hashes = [...new Set(lines.slice(0, MAX_LINES_PER_NOTE).filter(isTrackedLine).map(lineHash))]
  const added = remember(state, checkout.repoRoot, rel, hashes)
  if (added.length === 0) return 0
  await fs.mkdir(path.dirname(state.file), { recursive: true })
  await fs.appendFile(state.file, `${JSON.stringify({ r: checkout.repoRoot, f: rel, h: added, t: Date.now() })}\n`)
  // Not skipping past our own append: another process may have written before
  // it, and re-reading ours is harmless (remember ignores hashes it holds).
  return added.length
}

const reports = new WeakMap<object, { state: SeenState; records: number; result: ComprehensionReport }>()

/** How much of the code agents wrote in the repository holding `cwd` a person has looked at. */
export async function readComprehensionReport(cwd: string): Promise<ComprehensionReport> {
  const { report, files } = await readRepoEditedFiles(cwd)
  const state = seenState()
  await catchUp(state)
  // Attributing every line of every edited file is the expensive part. The cost
  // report is the same object until an edit or a file changes, and the store only
  // grows, so these two say whether the last answer still holds.
  const records = state.records.get(report.repoRoot) ?? 0
  const last = reports.get(report)
  if (last && last.state === state && last.records === records) return last.result
  const seen = state.repos.get(report.repoRoot) ?? new Map<string, Set<string>>()
  const empty = new Set<string>()
  const result = files
    .filter((file) => file.lines !== null)
    .map((file) => {
      const owners = attributeFileLines(file.lines!, file.records)
      return fileComprehension(file.path, file.lines!, owners, (index) => file.records[index], seen.get(file.path) ?? empty)
    })
    .filter((file) => file.agentLines > 0)
    .sort((a, b) => b.unseenLines - a.unseenLines || (b.newestAgentEditAt ?? 0) - (a.newestAgentEditAt ?? 0) || a.path.localeCompare(b.path))
  const agentLines = result.reduce((sum, file) => sum + file.agentLines, 0)
  const unseenLines = result.reduce((sum, file) => sum + file.unseenLines, 0)
  const built: ComprehensionReport = {
    repoRoot: report.repoRoot,
    generatedAt: Date.now(),
    files: result,
    totals: { agentLines, unseenLines, files: result.length, filesFullyUnseen: result.filter((file) => file.unseenLines === file.agentLines).length },
    seenRecords: records,
  }
  reports.set(report, { state, records, result: built })
  return built
}

/** A person says they have read the whole file: every line of it now counts as seen. */
export async function markFileSeen(file: string): Promise<number> {
  if (!path.isAbsolute(file)) return 0
  try {
    return await noteCodeSeen(file, (await fs.readFile(file, 'utf-8')).split('\n'))
  } catch {
    return 0
  }
}
