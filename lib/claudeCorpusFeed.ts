// What changed in the Claude store since the last poll, from the OS instead of a sweep.
//
// A sweep is a readdir of every project folder and a stat of every transcript: on a store of
// 1,200 folders and 700 transcripts that is ~1,900 file calls per 5s poll, and it was about half of
// an idle TUI's CPU. One recursive watch says which folders moved, so a poll of a quiet store
// touches no files and a poll while a turn runs reads one folder.
//
// The feed is a shortcut, never the authority: only a periodic refresh uses it, an explicit one
// always sweeps, and it sweeps by itself every CORPUS_RECONCILE_MS, on a watch error, and on an
// event that names nothing. Linux has no recursive watch (it would be one per folder), so it sweeps.
import { watch, type FSWatcher } from 'node:fs'
import { realpath } from 'node:fs/promises'
import type { ClaudeCorpus } from './claudeSessionListCache'

export const CORPUS_RECONCILE_MS = 60_000
const FEEDS_MAX = 4
const WATCHES_RECURSIVELY = process.platform === 'darwin' || process.platform === 'win32'

export type CorpusSource = {
  /** Every transcript in the store, or null when it cannot be read. */
  sweep: (root: string) => Promise<Map<string, string> | null>
  /** One folder's transcripts, keyed as the sweep keys them; empty when the folder is gone. */
  readProject: (root: string, project: string) => Promise<Map<string, string>>
  toCorpus: (stamps: Map<string, string>) => ClaudeCorpus
}

type Feed = {
  watcher: FSWatcher | null
  corpus: ClaudeCorpus | null
  sweptAt: number
  dirty: Set<string>
  /** An event that could not be attributed, or the watch failed: only a sweep can answer. */
  lost: boolean
  /** Reads run one at a time, or a read finding nothing dirty could answer with what an unfinished one is replacing. */
  tail: Promise<unknown>
}

const feeds = new Map<string, Feed>()

function openWatch(feed: Feed, root: string): void {
  try {
    const watcher = watch(root, { recursive: true, persistent: false }, (_event, file) => {
      if (!file) { feed.lost = true; return }
      const parts = String(file).split(/[\\/]/)
      // Sub-agent transcripts and tool results live deeper and are not listed.
      if (parts.length <= 2) feed.dirty.add(parts[0])
    })
    watcher.on('error', () => { watcher.close(); if (feed.watcher === watcher) feed.watcher = null; feed.lost = true })
    feed.watcher = watcher
  } catch {
    feed.watcher = null
  }
}

function feedFor(root: string): Feed {
  let feed = feeds.get(root)
  if (feed) feeds.delete(root)
  else feed = { watcher: null, corpus: null, sweptAt: 0, dirty: new Set(), lost: true, tail: Promise.resolve() }
  feeds.set(root, feed)
  while (feeds.size > FEEDS_MAX) {
    const [oldest, dropped] = feeds.entries().next().value!
    dropped.watcher?.close()
    feeds.delete(oldest)
  }
  return feed
}

export async function readCorpusFeed(root: string, source: CorpusSource, now: () => number = Date.now): Promise<ClaudeCorpus | null> {
  if (!WATCHES_RECURSIVELY) {
    const stamps = await source.sweep(root)
    return stamps && source.toCorpus(stamps)
  }
  const feed = feedFor(root)
  const read = feed.tail.then(async () => {
    if (!feed.corpus || !feed.watcher || feed.lost || now() - feed.sweptAt >= CORPUS_RECONCILE_MS) {
      // The watch opens before the sweep, and what it reports during one stays dirty for the next read.
      if (!feed.watcher) openWatch(feed, await realpath(root).catch(() => root))
      feed.dirty.clear()
      feed.lost = false
      const stamps = await source.sweep(root)
      feed.corpus = stamps && source.toCorpus(stamps)
      feed.sweptAt = now()
      return feed.corpus
    }
    if (!feed.dirty.size) return feed.corpus
    const projects = [...feed.dirty]
    feed.dirty.clear()
    const changed = await Promise.all(projects.map((project) => source.readProject(root, project)))
    const moved = new Set(projects)
    const stamps = new Map([...feed.corpus.stamps].filter(([file]) => !moved.has(file.slice(0, file.indexOf('/')))))
    for (const project of changed) for (const [file, stamp] of project) stamps.set(file, stamp)
    feed.corpus = stamps.size ? source.toCorpus(stamps) : null
    return feed.corpus
  })
  feed.tail = read.catch(() => { feed.lost = true })
  return read
}

export function closeCorpusFeeds(): void {
  for (const feed of feeds.values()) feed.watcher?.close()
  feeds.clear()
}
