// The Code Graph: sync a repository into SQLite, then answer structural questions from it.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { extractFile } from './extract'
import { languageForPath } from './parse'
import { resolveRef, type ResolveWorld } from './resolve'
import { CodeGraphStore, codeGraphFile, type FileRecord } from './store'
import { listSourceFiles, MAX_FILE_BYTES, readCodeGraphConfig } from './walk'
import {
  CODE_GRAPH_SCHEMA_VERSION,
  SYNC_STALE_MS,
  type CodeGraphStatus,
  type FileImport,
  type GraphEdge,
  type GraphNode,
  type GraphRef,
  type ImpactResult,
} from './types'

const UNINDEXED_LISTED = 20
const YIELD_EVERY_FILES = 25
const BATCH_FILES = 40
const TS_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']

const toplevel = (cwd: string) =>
  new Promise<string | null>((resolve) => {
    execFile('git', ['rev-parse', '--show-toplevel'], { cwd }, (error, stdout) => resolve(error ? null : stdout.trim() || null))
  })

/** The index belongs to a checkout, not a repository: a worktree's files differ from the main checkout's. */
export async function codeGraphRoot(cwd: string): Promise<string> {
  const real = await realpath(cwd)
  const top = await toplevel(real)
  return top ? await realpath(top) : real
}

const stores = new Map<string, Promise<CodeGraphStore>>()
export function openCodeGraph(root: string): Promise<CodeGraphStore> {
  let pending = stores.get(root)
  if (!pending) {
    pending = CodeGraphStore.open(root)
    stores.set(root, pending)
    pending.catch(() => stores.delete(root))
  }
  return pending
}
export async function closeCodeGraphs() {
  const open = [...stores.values()]
  stores.clear()
  for (const pending of open) (await pending.catch(() => null))?.close()
}

/** Which repository file a relative TypeScript import points at, if it is one of ours. */
export function resolveTsImport(fromPath: string, spec: string, files: ReadonlySet<string>): string {
  let base: string
  if (spec.startsWith('./') || spec.startsWith('../')) base = path.posix.normalize(path.posix.join(path.posix.dirname(fromPath), spec))
  else if (spec.startsWith('@/')) base = spec.slice(2)
  else return ''
  const stem = base.replace(/\.(m|c)?jsx?$/, '')
  const candidates = [
    base,
    ...TS_EXTENSIONS.map((ext) => base + ext),
    ...TS_EXTENSIONS.map((ext) => stem + ext),
    ...TS_EXTENSIONS.map((ext) => `${base}/index${ext}`),
  ]
  return candidates.find((candidate) => files.has(candidate)) ?? ''
}

export type SyncResult = {
  root: string
  scanned: number
  changed: number
  removed: number
  parsed: number
  unchanged: number
  refsResolved: number
  durationMs: number
}

const syncing = new Map<string, Promise<SyncResult>>()

/** Bring the index up to date with the checkout. One sync per root at a time; callers share it. */
export function syncCodeGraph(cwd: string, options: { force?: boolean } = {}): Promise<SyncResult> {
  const run = async () => {
    const root = await codeGraphRoot(cwd)
    const existing = syncing.get(root)
    if (existing) return existing
    const pending = syncRoot(root, options.force === true).finally(() => syncing.delete(root))
    syncing.set(root, pending)
    return pending
  }
  return run()
}

async function syncRoot(root: string, force: boolean): Promise<SyncResult> {
  const started = Date.now()
  const store = await openCodeGraph(root)
  const { files } = await listSourceFiles(root, await readCodeGraphConfig(root))
  const fileSet = new Set(files)
  const known = new Map(store.files().map((file) => [file.path, file]))

  const removed = [...known.keys()].filter((file) => !fileSet.has(file))
  const changed: FileRecord[] = []
  let unchanged = 0
  for (const [index, relative] of files.entries()) {
    if (index % YIELD_EVERY_FILES === 0) await new Promise((resolve) => setImmediate(resolve))
    const language = languageForPath(relative)!
    const before = known.get(relative)
    let info
    try {
      info = await stat(path.join(root, relative))
    } catch {
      removed.push(relative)
      continue
    }
    if (!force && before && before.size === info.size && before.mtime === info.mtimeMs && before.status !== 'failed') {
      unchanged++
      continue
    }
    if (info.size > MAX_FILE_BYTES) {
      changed.push({
        path: relative,
        lang: language,
        size: info.size,
        mtime: info.mtimeMs,
        hash: '',
        status: 'skipped',
        reason: `larger than ${MAX_FILE_BYTES / 1_000_000} MB`,
      })
      continue
    }
    const hash = createHash('sha1')
      .update(await readFile(path.join(root, relative)))
      .digest('hex')
    if (!force && before && before.hash === hash && before.status !== 'failed') {
      store.putFile({ ...before, size: info.size, mtime: info.mtimeMs })
      unchanged++
      continue
    }
    changed.push({ path: relative, lang: language, size: info.size, mtime: info.mtimeMs, hash, status: 'ok', reason: '' })
  }

  // A sync that died between storing files and resolving them leaves references with no edges, and
  // those files now look unchanged. The marker is what says the last resolve did not finish.
  const resolveEverything = force || store.meta('resolved') === '0'
  store.setMeta('resolved', '0')
  const affectedNames = new Set<string>()
  const changedPaths = new Set(changed.map((record) => record.path))
  for (const file of removed)
    store.transaction(() => {
      for (const name of store.dropFile(file)) affectedNames.add(name)
    })

  // Parse and store in batches: holding every file's tree-walk result at once is what a large repository cannot afford.
  let parsed = 0
  for (let from = 0; from < changed.length; from += BATCH_FILES) {
    await new Promise((resolve) => setImmediate(resolve))
    const extracted = new Map<string, Awaited<ReturnType<typeof extractFile>>>()
    const batch = changed.slice(from, from + BATCH_FILES)
    for (const record of batch) {
      if (record.status === 'skipped') continue
      try {
        const result = await extractFile(record.path, languageForPath(record.path)!, await readFile(path.join(root, record.path), 'utf8'))
        parsed++
        if (result.hadSyntaxErrors) {
          record.status = 'syntax-errors'
          record.reason = 'The grammar reported syntax errors; symbols outside the broken region are kept'
        }
        for (const imported of result.imports) imported.resolvedPath = resolveTsImport(record.path, imported.spec, fileSet)
        extracted.set(record.path, result)
      } catch (error) {
        record.status = 'failed'
        record.reason = error instanceof Error ? error.message : String(error)
      }
    }
    store.transaction(() => {
      for (const record of batch) {
        for (const name of store.dropFile(record.path)) affectedNames.add(name)
        store.putFile(record)
        const result = extracted.get(record.path)
        if (!result) continue
        for (const node of result.nodes) affectedNames.add(node.name)
        store.putNodes(result.nodes)
        store.putRefs(result.refs)
        store.putImports(result.imports)
        store.putEdges(containsEdges(result.nodes), null)
      }
    })
  }

  // A file appearing or disappearing can change what another file's relative import points at.
  const movedImports = new Set<string>()
  if (removed.length || changed.length) {
    for (const entry of store.allImports()) {
      if (!entry.spec.startsWith('.') && !entry.spec.startsWith('@/')) continue
      const resolved = resolveTsImport(entry.path, entry.spec, fileSet)
      if (resolved !== entry.resolvedPath) {
        store.setResolvedImport(entry.path, entry.spec, resolved)
        movedImports.add(entry.path)
      }
    }
  }

  const refsResolved = resolveAffected(store, changedPaths, affectedNames, movedImports, resolveEverything)
  store.setMeta('resolved', '1')
  store.setMeta('indexed_at', String(Date.now()))
  store.setMeta('summary', JSON.stringify({ ...store.counts(), languages: languageCounts(store.files()) }))
  store.setMeta('synced_at', String(Date.now()))
  return { root, scanned: files.length, changed: changed.length, removed: removed.length, parsed, unchanged, refsResolved, durationMs: Date.now() - started }
}

function containsEdges(nodes: readonly GraphNode[]): GraphEdge[] {
  const byQname = new Map<string, GraphNode>()
  for (const node of nodes) if (node.kind !== 'file') byQname.set(node.qname, node)
  const file = nodes.find((node) => node.kind === 'file')
  const edges: GraphEdge[] = []
  for (const node of nodes) {
    if (node.kind === 'file') continue
    const parent = (node.container && byQname.get(node.container)) || file
    if (parent && parent.id !== node.id) edges.push({ fromId: parent.id, toId: node.id, kind: 'contains', heuristic: false, line: node.line })
  }
  return edges
}

function createWorld(store: CodeGraphStore): ResolveWorld {
  const byName = new Map<string, GraphNode[]>(),
    nodes = new Map<string, GraphNode | undefined>(),
    imports = new Map<string, FileImport[]>(),
    bases = new Map<string, string[]>()
  const world: ResolveWorld = {
    byName: (name) => {
      let hit = byName.get(name)
      if (!hit) {
        hit = store.nodesByName(name)
        byName.set(name, hit)
      }
      return hit
    },
    node: (id) => {
      if (!nodes.has(id)) nodes.set(id, store.node(id))
      return nodes.get(id)
    },
    importsOf: (file) => {
      let hit = imports.get(file)
      if (!hit) {
        hit = store.importsOf(file)
        imports.set(file, hit)
      }
      return hit
    },
    basesOf: (qname) => {
      let hit = bases.get(qname)
      if (!hit) {
        hit = [
          ...new Set(
            store.baseNamesOf(qname).flatMap((name) =>
              world
                .byName(name)
                .filter((node) => node.kind === 'class' || node.kind === 'struct' || node.kind === 'record' || node.kind === 'interface')
                .map((node) => node.qname),
            ),
          ),
        ]
        bases.set(qname, hit)
      }
      return hit
    },
  }
  return world
}

/** Re-resolve the references a change could have affected: those in changed files, those naming something that changed, those in files whose imports moved. */
function resolveAffected(
  store: CodeGraphStore,
  changedPaths: ReadonlySet<string>,
  names: ReadonlySet<string>,
  movedImports: ReadonlySet<string>,
  everything: boolean,
): number {
  const refs = new Map<number, GraphRef & { id: number }>()
  if (everything) for (const ref of store.allRefs()) refs.set(ref.id, ref)
  for (const file of [...changedPaths, ...movedImports]) for (const ref of store.refsByPath(file)) refs.set(ref.id, ref)
  // A call through `import { a as b }` is written `b`, so a change to `a` must also look for `b`.
  const written = new Set(names)
  for (const entry of store.allImports()) {
    const fromChangedFile = entry.resolvedPath !== '' && changedPaths.has(entry.resolvedPath)
    for (const [local, imported] of Object.entries(entry.names)) if (fromChangedFile || names.has(imported)) written.add(local)
    if (entry.alias && fromChangedFile) written.add(entry.alias)
  }
  for (const ref of store.refsByNames([...written])) refs.set(ref.id, ref)
  if (!refs.size) return 0
  const world = createWorld(store)
  store.transaction(() => {
    store.dropEdgesForRefs([...refs.keys()])
    for (const ref of refs.values()) store.putEdges(resolveRef(ref, world), ref.id)
  })
  return refs.size
}

// ───────────────────────────── reading ─────────────────────────────

export type ReadyOptions = { sync?: 'never' | 'if-stale' | 'always' }

/** The store for a checkout, synced first when it has never been or is stale. */
export async function readyCodeGraph(cwd: string, options: ReadyOptions = {}): Promise<{ root: string; store: CodeGraphStore; indexed: boolean }> {
  const root = await codeGraphRoot(cwd)
  const store = await openCodeGraph(root)
  const syncedAt = Number(store.meta('synced_at') ?? 0)
  const mode = options.sync ?? 'if-stale'
  if (mode === 'always' || (mode === 'if-stale' && Date.now() - syncedAt > SYNC_STALE_MS)) await syncCodeGraph(root)
  return { root, store, indexed: store.meta('indexed_at') !== null }
}

export async function codeGraphStatus(cwd: string, options: ReadyOptions = { sync: 'never' }): Promise<CodeGraphStatus> {
  const { root, store, indexed } = await readyCodeGraph(cwd, options)
  const counts = store.counts(),
    files = store.files()
  const languages = languageCounts(files)
  const unindexed = files.filter((file) => file.status !== 'ok')
  return {
    root,
    indexed,
    files: counts.files,
    symbols: counts.symbols,
    edges: counts.edges,
    heuristicEdges: counts.heuristic,
    languages,
    unindexed: unindexed.slice(0, UNINDEXED_LISTED).map((file) => ({ path: file.path, status: file.status, reason: file.reason })),
    unindexedTotal: unindexed.length,
    indexedAt: store.meta('indexed_at') ? Number(store.meta('indexed_at')) : null,
    schemaVersion: CODE_GRAPH_SCHEMA_VERSION,
  }
}

function languageCounts(files: readonly FileRecord[]): Record<string, number> {
  const languages: Record<string, number> = {}
  for (const file of files) if (file.status !== 'skipped') languages[file.lang] = (languages[file.lang] ?? 0) + 1
  return languages
}

export type CodeGraphSummary = { files: number; symbols: number; edges: number; heuristic: number; languages: Record<string, number> }

/** What the last sync found, without creating an index or touching the checkout: null when there is none. */
export async function peekCodeGraphSummary(cwd: string): Promise<CodeGraphSummary | null> {
  const root = await codeGraphRoot(cwd)
  if (
    !stores.has(root) &&
    !(await stat(codeGraphFile(root)).then(
      () => true,
      () => false,
    ))
  )
    return null
  try {
    const raw = (await openCodeGraph(root)).meta('summary')
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

/** Files whose callers cannot be known, as paths. */
export const unreadableFiles = (store: CodeGraphStore) =>
  store
    .files()
    .filter((file) => file.status === 'failed' || file.status === 'skipped')
    .map((file) => file.path)

export function resolveSymbol(store: CodeGraphStore, text: string): GraphNode[] {
  const wanted = text.trim().replace(/\(\)$/, '')
  if (!wanted) return []
  // `src/a.ts#validate`: the name as declared in one file, which is how two same-named functions are told apart.
  const hash = wanted.indexOf('#')
  if (hash > 0) {
    const file = wanted.slice(0, hash)
    return resolveSymbol(store, wanted.slice(hash + 1)).filter((node) => node.path === file || node.path.endsWith(`/${file}`))
  }
  const file = store.nodesByQname(wanted).filter((node) => node.kind === 'file')
  if (file.length) return file
  const exact = store.nodesByQname(wanted).filter((node) => node.kind !== 'file')
  if (exact.length) return exact
  if (wanted.includes('.')) {
    const suffix = store.stmt("SELECT * FROM nodes WHERE kind!='file' AND qname LIKE ? ESCAPE '\\' LIMIT 50").all(`%.${wanted.replace(/[%_\\]/g, '\\$&')}`)
    if (suffix.length) return store.nodesByQname(String(suffix[0].qname))
  }
  const byPath = store.stmt("SELECT * FROM nodes WHERE kind='file' AND qname LIKE ? ESCAPE '\\' LIMIT 5").all(`%${wanted.replace(/[%_\\]/g, '\\$&')}`)
  if (byPath.length === 1) return store.nodesByQname(String(byPath[0].qname)).filter((node) => node.kind === 'file')
  return store.nodesByName(wanted)
}

const KIND_WEIGHT: Record<string, number> = {
  class: 6,
  struct: 6,
  record: 6,
  interface: 6,
  enum: 5,
  function: 5,
  method: 5,
  constructor: 3,
  type_alias: 3,
  property: 2,
  constant: 2,
  field: 1,
  enum_member: 1,
  namespace: 1,
  file: 0,
}
const ftsQuery = (text: string) =>
  [
    ...new Set(
      text
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .match(/[a-z0-9]{2,}/g) ?? [],
    ),
  ]
    .slice(0, 12)
    .map((word) => `"${word}"*`)
    .join(' OR ')

export function searchSymbols(
  store: CodeGraphStore,
  query: string,
  options: { kind?: string; limit?: number } = {},
): Array<{ node: GraphNode; score: number }> {
  const limit = options.limit ?? 20
  const scores = new Map<string, { node: GraphNode; score: number }>()
  const add = (node: GraphNode, score: number) => {
    if (node.kind === 'file' || (options.kind && node.kind !== options.kind)) return
    const key = `${node.qname}|${node.kind}`
    const total = score + (KIND_WEIGHT[node.kind] ?? 0) + (node.exported ? 2 : 0)
    const held = scores.get(key)
    if (!held || held.score < total) scores.set(key, { node, score: total })
  }
  const tokens = query.match(/[A-Za-z_$][\w$.]*/g) ?? []
  for (const token of tokens) {
    for (const node of store.nodesByQname(token)) add(node, 120)
    for (const node of store.nodesByName(token.split('.').pop()!)) add(node, 100)
  }
  for (const { node, rank } of store.searchFts(ftsQuery(query), limit * 3)) add(node, 10 + Math.min(30, -rank))
  if (!scores.size && query.trim()) for (const node of store.searchLike(query.trim(), limit * 3)) add(node, 5)
  return [...scores.values()].sort((a, b) => b.score - a.score || a.node.qname.localeCompare(b.node.qname)).slice(0, limit)
}

export type CallRow = { node: GraphNode; line: number; heuristic: boolean; via: GraphNode }

function callEdges(
  store: CodeGraphStore,
  symbol: string,
  direction: 'callers' | 'callees',
  limit = 100,
): { targets: GraphNode[]; rows: CallRow[]; total: number } {
  const targets = resolveSymbol(store, symbol)
  const rows: CallRow[] = []
  let total = 0
  for (const target of targets) {
    const edges = direction === 'callers' ? store.edgesTo(target.id, ['calls']) : store.edgesFrom(target.id, ['calls'])
    for (const edge of edges) {
      total++
      if (rows.length >= limit) continue
      const node = store.node(direction === 'callers' ? edge.fromId : edge.toId)
      if (node) rows.push({ node, line: edge.line, heuristic: edge.heuristic, via: target })
    }
  }
  return { targets, rows, total }
}
export const callersOf = (store: CodeGraphStore, symbol: string, limit?: number) => callEdges(store, symbol, 'callers', limit)
export const calleesOf = (store: CodeGraphStore, symbol: string, limit?: number) => callEdges(store, symbol, 'callees', limit)

/** What a change to `symbol` can reach: callers, subclasses and implementers, walked outwards. */
export function impactOf(store: CodeGraphStore, symbol: string, options: { depth?: number; limit?: number } = {}): ImpactResult {
  const maxDepth = Math.min(Math.max(options.depth ?? 3, 1), 6),
    limit = options.limit ?? 200
  const targets = resolveSymbol(store, symbol).filter((node) => node.kind !== 'file')
  // A type's members are part of it: changing the class changes what its methods' callers depend on.
  const start = new Map<string, GraphNode>()
  for (const target of targets) {
    start.set(target.id, target)
    for (const member of store.membersOf(target.qname)) start.set(member.id, member)
  }
  const seen = new Map<string, { node: GraphNode; depth: number; heuristic: boolean }>()
  let frontier = [...start.values()].map((node) => ({ node, heuristic: false }))
  let truncated = false
  for (let depth = 1; depth <= maxDepth && frontier.length && !truncated; depth++) {
    const next: typeof frontier = []
    for (const { node, heuristic } of frontier) {
      for (const edge of store.edgesTo(node.id, ['calls', 'extends', 'implements'])) {
        if (start.has(edge.fromId) || seen.has(edge.fromId)) continue
        const from = store.node(edge.fromId)
        if (!from) continue
        const viaHeuristic = heuristic || edge.heuristic
        seen.set(from.id, { node: from, depth, heuristic: viaHeuristic })
        next.push({ node: from, heuristic: viaHeuristic })
        if (seen.size >= limit) {
          truncated = true
          break
        }
      }
      if (truncated) break
    }
    frontier = next
  }
  const affected = [...seen.values()].sort((a, b) => a.depth - b.depth || a.node.qname.localeCompare(b.node.qname))
  return { symbol, affected, heuristicHops: affected.filter((entry) => entry.heuristic).length, unknownFiles: unreadableFiles(store), truncated }
}

export async function readExcerpt(root: string, node: GraphNode, maxLines = 40): Promise<string> {
  try {
    const lines = (await readFile(path.join(root, node.path), 'utf8')).split('\n')
    const end = Math.min(node.endLine, node.line + maxLines - 1)
    const width = String(end).length
    const body = lines
      .slice(node.line - 1, end)
      .map((text, index) => `${String(node.line + index).padStart(width)}  ${text}`)
      .join('\n')
    return node.endLine > end ? `${body}\n${' '.repeat(width)}  … ${node.endLine - end} more lines` : body
  } catch {
    return '(source unavailable)'
  }
}
