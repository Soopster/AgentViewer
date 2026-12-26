// Each owner opens an independent connection. An empty ATTACH filename gives
// SQLite a private delete-on-close file (Bun treats new Database('') as RAM).
// No persistent paths, reusable JSC snapshots or user-managed cleanup.
type Statement = {
  run(...args: (number | Uint8Array)[]): unknown
  get(...args: number[]): { data: Uint8Array } | null
}
type Connection = { exec(sql: string): void; query(sql: string): Statement; close(): void }

export class TranscriptPageStore {
  private readonly put: Statement
  private readonly get: Statement
  private readonly drop: Statement
  private constructor(private db: Connection) {
    // TEMP databases can inherit a 20,000-page spill threshold even with a
    // 1 MiB cache. Let SQLite spill once the configured cache is full.
    db.exec(`PRAGMA temp_store=FILE;
      ATTACH DATABASE '' AS spool;
      PRAGMA spool.cache_size=-1024;
      PRAGMA spool.cache_spill=1;
      PRAGMA spool.mmap_size=0;
      PRAGMA spool.journal_mode=MEMORY;
      CREATE TABLE spool.pages (doc INTEGER, part INTEGER, data BLOB, PRIMARY KEY(doc, part)) WITHOUT ROWID;`)
    this.put = db.query('INSERT INTO spool.pages VALUES (?, ?, ?)')
    this.get = db.query('SELECT data FROM spool.pages WHERE doc=? AND part=?')
    this.drop = db.query('DELETE FROM spool.pages WHERE doc=?')
  }
  static open() {
    // Lazy: Node-based formatters and small readers never open a database.
    const { Database } = require('bun:sqlite')
    const db = new Database(':memory:')
    try { return new TranscriptPageStore(db) }
    catch (error) { db.close(); throw error }
  }
  write(doc: number, part: number, bytes: Uint8Array) { this.put.run(doc, part, bytes) }
  read(doc: number, part: number) {
    const row = this.get.get(doc, part)
    if (!row) throw new Error('Transcript page missing')
    return row.data
  }
  release(doc: number) { this.drop.run(doc) }
  close() { this.db.close() }
}
