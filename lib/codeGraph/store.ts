// SQLite persistence: one database per repository. `node:sqlite` / `bun:sqlite` are loaded through an
// eval'd import because bundling rewrites them (see docs/notes/search-index.md).
import { isTestPath } from './paths'
import { createHash } from 'node:crypto'
import { chmod, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { CODE_GRAPH_SCHEMA_VERSION, type FileImport, type FileStatus, type GraphEdge, type GraphNode, type GraphRef } from './types'

type Row = Record<string, string | number | null>
type Statement = { get(...args: unknown[]): Row | undefined; all(...args: unknown[]): Row[]; run(...args: unknown[]): { lastInsertRowid: number | bigint } }
export type GraphDatabase = { exec(sql: string): void; prepare(sql: string): Statement; close(): void }

export type FileRecord = { path: string; lang: string; size: number; mtime: number; hash: string; status: FileStatus; reason: string }

export const codeGraphDirectory = () => process.env.BRUMBY_CODE_GRAPH_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), '.brumby-data', 'code-graph')
export const codeGraphFile = (root: string) => path.join(codeGraphDirectory(), `${createHash('sha256').update(root).digest('hex')}.sqlite`)

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY, lang TEXT NOT NULL, size INTEGER NOT NULL, mtime REAL NOT NULL, hash TEXT NOT NULL, status TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS nodes(id TEXT PRIMARY KEY, path TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, qname TEXT NOT NULL, container TEXT NOT NULL, ns TEXT NOT NULL, line INTEGER NOT NULL, end_line INTEGER NOT NULL, signature TEXT NOT NULL, arity INTEGER NOT NULL, exported INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS nodes_path ON nodes(path);
CREATE INDEX IF NOT EXISTS nodes_name ON nodes(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS nodes_qname ON nodes(qname);
CREATE INDEX IF NOT EXISTS nodes_container ON nodes(container);
CREATE TABLE IF NOT EXISTS refs(id INTEGER PRIMARY KEY, path TEXT NOT NULL, from_id TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, qualifier TEXT NOT NULL, arity INTEGER NOT NULL, line INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS refs_path ON refs(path);
CREATE INDEX IF NOT EXISTS refs_name ON refs(name);
CREATE TABLE IF NOT EXISTS imports(path TEXT NOT NULL, spec TEXT NOT NULL, alias TEXT NOT NULL, names TEXT NOT NULL, is_static INTEGER NOT NULL, resolved_path TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS imports_path ON imports(path);
CREATE TABLE IF NOT EXISTS edges(from_id TEXT NOT NULL, to_id TEXT NOT NULL, kind TEXT NOT NULL, heuristic INTEGER NOT NULL, line INTEGER NOT NULL, ref_id INTEGER);
CREATE INDEX IF NOT EXISTS edges_from ON edges(from_id);
CREATE INDEX IF NOT EXISTS edges_to ON edges(to_id);
CREATE INDEX IF NOT EXISTS edges_ref ON edges(ref_id);
`

/** Split `getUserById` / `get_user_by_id` into words, so a search for "user" finds it. */
export const identifierWords = (text: string) =>
  text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .toLowerCase()
    .trim()

const nodeFromRow = (row: Row): GraphNode => ({
  id: String(row.id),
  path: String(row.path),
  kind: row.kind as GraphNode['kind'],
  name: String(row.name),
  qname: String(row.qname),
  container: String(row.container),
  ns: String(row.ns),
  line: Number(row.line),
  endLine: Number(row.end_line),
  signature: String(row.signature),
  arity: Number(row.arity),
  exported: Boolean(row.exported),
})

export class CodeGraphStore {
  fts = true
  private readonly statements = new Map<string, Statement>()
  constructor(
    readonly db: GraphDatabase,
    readonly file: string,
  ) {}

  /** Prepared statements are native objects; preparing one per call in a resolve loop held ~900MB on a large repository. */
  stmt(sql: string): Statement {
    let statement = this.statements.get(sql)
    if (!statement) {
      statement = this.db.prepare(sql)
      this.statements.set(sql, statement)
    }
    return statement
  }

  static async open(root: string): Promise<CodeGraphStore> {
    const file = codeGraphFile(root)
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
    const db: GraphDatabase = process.versions.bun
      ? new (await (0, eval)('import("bun:sqlite")')).Database(file, { create: true })
      : new (await (0, eval)('import("node:sqlite")')).DatabaseSync(file)
    await chmod(file, 0o600).catch(() => undefined)
    db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL')
    const store = new CodeGraphStore(db, file)
    store.migrate()
    return store
  }

  /** An index from another schema is a cache, not data: drop it and let the next sync rebuild. */
  private migrate() {
    const hasMeta = this.stmt("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'").get()
    const version = hasMeta ? Number(this.stmt("SELECT value FROM meta WHERE key='schema'").get()?.value ?? 0) : 0
    if (hasMeta && version !== CODE_GRAPH_SCHEMA_VERSION) {
      for (const table of ['edges', 'imports', 'refs', 'nodes', 'files', 'meta', 'nodes_fts']) this.db.exec(`DROP TABLE IF EXISTS ${table}`)
    }
    this.db.exec(SCHEMA)
    try {
      this.db.exec('CREATE VIRTUAL TABLE IF NOT EXISTS nodes_fts USING fts5(words, qname, signature, tokenize="unicode61")')
    } catch {
      this.fts = false
    }
    this.setMeta('schema', String(CODE_GRAPH_SCHEMA_VERSION))
  }

  close() {
    this.statements.clear()
    this.db.close()
  }
  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  meta(key: string) {
    const row = this.stmt('SELECT value FROM meta WHERE key=?').get(key)
    return row ? String(row.value) : null
  }
  setMeta(key: string, value: string) {
    this.stmt('INSERT INTO meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value)
  }

  files(): FileRecord[] {
    return this.stmt('SELECT * FROM files')
      .all()
      .map((row) => ({
        path: String(row.path),
        lang: String(row.lang),
        size: Number(row.size),
        mtime: Number(row.mtime),
        hash: String(row.hash),
        status: row.status as FileStatus,
        reason: String(row.reason),
      }))
  }
  putFile(file: FileRecord) {
    this.stmt(
      'INSERT INTO files(path,lang,size,mtime,hash,status,reason) VALUES (?,?,?,?,?,?,?) ON CONFLICT(path) DO UPDATE SET lang=excluded.lang,size=excluded.size,mtime=excluded.mtime,hash=excluded.hash,status=excluded.status,reason=excluded.reason',
    ).run(file.path, file.lang, file.size, file.mtime, file.hash, file.status, file.reason)
  }

  /** Remove everything a file contributed. Returns the names it defined, which may have changed what other files resolve to. */
  dropFile(filePath: string): string[] {
    const names = this.stmt('SELECT DISTINCT name FROM nodes WHERE path=?')
      .all(filePath)
      .map((row) => String(row.name))
    if (this.fts)
      for (const row of this.stmt('SELECT rowid FROM nodes WHERE path=?').all(filePath)) this.stmt('DELETE FROM nodes_fts WHERE rowid=?').run(row.rowid)
    this.stmt('DELETE FROM edges WHERE from_id IN (SELECT id FROM nodes WHERE path=?) OR to_id IN (SELECT id FROM nodes WHERE path=?)').run(filePath, filePath)
    this.stmt('DELETE FROM nodes WHERE path=?').run(filePath)
    this.stmt('DELETE FROM refs WHERE path=?').run(filePath)
    this.stmt('DELETE FROM imports WHERE path=?').run(filePath)
    this.stmt('DELETE FROM files WHERE path=?').run(filePath)
    return names
  }

  putNodes(nodes: readonly GraphNode[]) {
    const insert = this.stmt(
      'INSERT OR REPLACE INTO nodes(id,path,kind,name,qname,container,ns,line,end_line,signature,arity,exported) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    )
    const index = this.fts ? this.stmt('INSERT INTO nodes_fts(rowid,words,qname,signature) VALUES (?,?,?,?)') : null
    for (const node of nodes) {
      const { lastInsertRowid } = insert.run(
        node.id,
        node.path,
        node.kind,
        node.name,
        node.qname,
        node.container,
        node.ns,
        node.line,
        node.endLine,
        node.signature,
        node.arity,
        node.exported ? 1 : 0,
      )
      if (index && node.kind !== 'file') index.run(lastInsertRowid, identifierWords(`${node.name} ${node.qname}`), node.qname, node.signature)
    }
  }
  putRefs(refs: readonly GraphRef[]) {
    const insert = this.stmt('INSERT INTO refs(path,from_id,kind,name,qualifier,arity,line) VALUES (?,?,?,?,?,?,?)')
    for (const ref of refs) insert.run(ref.path, ref.fromId, ref.kind, ref.name, ref.qualifier, ref.arity, ref.line)
  }
  putImports(imports: readonly FileImport[]) {
    const insert = this.stmt('INSERT INTO imports(path,spec,alias,names,is_static,resolved_path) VALUES (?,?,?,?,?,?)')
    for (const entry of imports) insert.run(entry.path, entry.spec, entry.alias, JSON.stringify(entry.names), entry.isStatic ? 1 : 0, entry.resolvedPath)
  }
  putEdges(edges: readonly GraphEdge[], refId: number | null) {
    const insert = this.stmt('INSERT INTO edges(from_id,to_id,kind,heuristic,line,ref_id) VALUES (?,?,?,?,?,?)')
    for (const edge of edges) insert.run(edge.fromId, edge.toId, edge.kind, edge.heuristic ? 1 : 0, edge.line, refId)
  }

  allNodes(): GraphNode[] {
    return this.stmt('SELECT * FROM nodes').all().map(nodeFromRow)
  }
  node(id: string): GraphNode | undefined {
    const row = this.stmt('SELECT * FROM nodes WHERE id=?').get(id)
    return row ? nodeFromRow(row) : undefined
  }
  nodesByName(name: string): GraphNode[] {
    return this.stmt("SELECT * FROM nodes WHERE name=? COLLATE NOCASE AND kind!='file' LIMIT 200").all(name).map(nodeFromRow)
  }
  nodesByQname(qname: string): GraphNode[] {
    return this.stmt('SELECT * FROM nodes WHERE qname=?').all(qname).map(nodeFromRow)
  }
  nodesInFile(filePath: string): GraphNode[] {
    return this.stmt('SELECT * FROM nodes WHERE path=? ORDER BY line').all(filePath).map(nodeFromRow)
  }
  membersOf(qname: string): GraphNode[] {
    return this.stmt('SELECT * FROM nodes WHERE container=?').all(qname).map(nodeFromRow)
  }
  searchFts(match: string, limit: number): Array<{ node: GraphNode; rank: number }> {
    if (!this.fts || !match) return []
    try {
      return this.stmt(
        'SELECT n.*, bm25(nodes_fts) AS rank FROM nodes_fts JOIN nodes n ON n.rowid = nodes_fts.rowid WHERE nodes_fts MATCH ? ORDER BY rank LIMIT ?',
      )
        .all(match, limit)
        .map((row) => ({ node: nodeFromRow(row), rank: Number(row.rank) }))
    } catch {
      return []
    }
  }
  searchLike(term: string, limit: number): GraphNode[] {
    const pattern = `%${term.replace(/[%_\\]/g, '\\$&')}%`
    return this.stmt("SELECT * FROM nodes WHERE (name LIKE ? ESCAPE '\\' OR qname LIKE ? ESCAPE '\\') AND kind!='file' LIMIT ?")
      .all(pattern, pattern, limit)
      .map(nodeFromRow)
  }

  refsByPath(filePath: string): Array<GraphRef & { id: number }> {
    return this.stmt('SELECT * FROM refs WHERE path=?').all(filePath).map(refFromRow)
  }
  refsByNames(names: readonly string[]): Array<GraphRef & { id: number }> {
    const out: Array<GraphRef & { id: number }> = []
    for (let i = 0; i < names.length; i += 400) {
      const slice = names.slice(i, i + 400)
      out.push(
        ...this.stmt(`SELECT * FROM refs WHERE name IN (${slice.map(() => '?').join(',')})`)
          .all(...slice)
          .map(refFromRow),
      )
    }
    return out
  }
  /** Names written in `extends`/`implements` position by declarations of `qname`. */
  baseNamesOf(qname: string): string[] {
    return this.stmt("SELECT DISTINCT r.name FROM refs r JOIN nodes n ON n.id=r.from_id WHERE n.qname=? AND r.kind IN ('extends','implements')")
      .all(qname)
      .map((row) => String(row.name))
  }
  allRefs(): Array<GraphRef & { id: number }> {
    return this.stmt('SELECT * FROM refs').all().map(refFromRow)
  }
  refsOfKind(kind: string): Array<GraphRef & { id: number }> {
    return this.stmt('SELECT * FROM refs WHERE kind=?').all(kind).map(refFromRow)
  }
  dropEdgesForRefs(ids: readonly number[]) {
    const drop = this.stmt('DELETE FROM edges WHERE ref_id=?')
    for (const id of ids) drop.run(id)
  }
  importsOf(filePath: string): FileImport[] {
    return this.stmt('SELECT * FROM imports WHERE path=?').all(filePath).map(importFromRow)
  }
  allImports(): FileImport[] {
    return this.stmt('SELECT * FROM imports').all().map(importFromRow)
  }
  setResolvedImport(filePath: string, spec: string, resolvedPath: string) {
    this.stmt('UPDATE imports SET resolved_path=? WHERE path=? AND spec=?').run(resolvedPath, filePath, spec)
  }

  edgesFrom(id: string, kinds: readonly string[]) {
    return this.edgeRows('from_id', id, kinds)
  }
  edgesTo(id: string, kinds: readonly string[]) {
    return this.edgeRows('to_id', id, kinds)
  }
  private edgeRows(column: 'from_id' | 'to_id', id: string, kinds: readonly string[]): GraphEdge[] {
    return this.stmt(`SELECT * FROM edges WHERE ${column}=? AND kind IN (${kinds.map(() => '?').join(',')})`)
      .all(id, ...kinds)
      .map((row) => ({
        fromId: String(row.from_id),
        toId: String(row.to_id),
        kind: row.kind as GraphEdge['kind'],
        heuristic: Boolean(row.heuristic),
        line: Number(row.line),
      }))
  }

  symbolsByFile(): Map<string, number> {
    return new Map(
      this.stmt("SELECT path, COUNT(*) n FROM nodes WHERE kind!='file' GROUP BY path")
        .all()
        .map((row) => [String(row.path), Number(row.n)]),
    )
  }

  /** The symbols most other code depends on, counted by distinct caller over scope-resolved links only: a name-only match (`.trim()`) would make every builtin-named method a hot spot. */
  hotSpots(limit: number, options: { includeTests?: boolean } = {}): Array<{ node: GraphNode; dependents: number; files: number }> {
    // Callers in test files are not counted either: a helper every smoke test uses is not a hot spot of the product.
    const counted = options.includeTests
      ? this.stmt(
          "SELECT to_id, COUNT(DISTINCT from_id) n FROM edges WHERE kind IN ('calls','extends','implements') AND heuristic=0 GROUP BY to_id ORDER BY n DESC LIMIT ?",
        ).all(limit * 4)
      : this.stmt(
          "SELECT e.to_id, COUNT(DISTINCT e.from_id) n FROM edges e JOIN nodes f ON f.id=e.from_id WHERE e.kind IN ('calls','extends','implements') AND e.heuristic=0 AND f.path NOT GLOB '*Smoke*' AND f.path NOT GLOB '*.test.*' AND f.path NOT GLOB '*.spec.*' AND f.path NOT GLOB '*/tests/*' AND f.path NOT GLOB '*/__tests__/*' GROUP BY e.to_id ORDER BY n DESC LIMIT ?",
        ).all(limit * 4)
    return counted
      .flatMap((row) => {
        const node = this.node(String(row.to_id))
        return node && node.kind !== 'file' && (options.includeTests || !isTestPath(node.path))
          ? [{ node, dependents: Number(row.n), files: this.filesUsing(node.id) }]
          : []
      })
      .slice(0, limit)
  }

  /** Scope-resolved links between different files, weighted by how many symbols-to-symbols links join them. */
  fileLinks(): Array<{ a: string; b: string; weight: number }> {
    return this.stmt(
      "SELECT x.path a, y.path b, COUNT(*) n FROM edges e JOIN nodes x ON x.id=e.from_id JOIN nodes y ON y.id=e.to_id WHERE e.heuristic=0 AND e.kind IN ('calls','extends','implements') AND x.path!=y.path GROUP BY x.path, y.path",
    )
      .all()
      .map((row) => ({ a: String(row.a), b: String(row.b), weight: Number(row.n) }))
  }

  /** How many different files hold a scope-resolved caller of this symbol. */
  filesUsing(id: string): number {
    return Number(
      this.stmt(
        "SELECT COUNT(DISTINCT f.path) n FROM edges e JOIN nodes f ON f.id=e.from_id WHERE e.to_id=? AND e.heuristic=0 AND e.kind IN ('calls','extends','implements')",
      ).get(id)?.n ?? 0,
    )
  }

  counts() {
    const count = (sql: string) => Number(this.stmt(sql).get()?.n ?? 0)
    return {
      files: count("SELECT COUNT(*) n FROM files WHERE status!='skipped'"),
      symbols: count("SELECT COUNT(*) n FROM nodes WHERE kind!='file'"),
      edges: count("SELECT COUNT(*) n FROM edges WHERE kind!='contains'"),
      heuristic: count('SELECT COUNT(*) n FROM edges WHERE heuristic=1'),
    }
  }
}

const refFromRow = (row: Row): GraphRef & { id: number } => ({
  id: Number(row.id),
  path: String(row.path),
  fromId: String(row.from_id),
  kind: row.kind as GraphRef['kind'],
  name: String(row.name),
  qualifier: String(row.qualifier),
  arity: Number(row.arity),
  line: Number(row.line),
})
const importFromRow = (row: Row): FileImport => ({
  path: String(row.path),
  spec: String(row.spec),
  alias: String(row.alias),
  names: JSON.parse(String(row.names)),
  isStatic: Boolean(row.is_static),
  resolvedPath: String(row.resolved_path),
})
