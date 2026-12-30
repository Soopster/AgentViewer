// Bytes set aside in a temporary file of this process's own. Nobody else can open it: it is made
// private and, where the system allows, has no name from the moment it exists.
//
// It was a private SQLite database, which cost 4MB of memory to hold bytes nothing ever searches.
import { closeSync, ftruncateSync, mkdtempSync, openSync, readSync, rmSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

type Extent = { at: number; size: number }

export class TranscriptPageStore {
  private readonly docs = new Map<number, Map<number, Extent>>()
  /** Released space, in file order and never touching. */
  private free: Extent[] = []
  private end = 0
  private closed = false
  private constructor(
    private readonly file: number,
    private readonly discard: () => void,
  ) {}

  static open() {
    const folder = mkdtempSync(path.join(tmpdir(), 'brumby-pages-'))
    const remove = () => rmSync(folder, { recursive: true, force: true })
    let file: number
    try {
      file = openSync(path.join(folder, 'pages'), 'wx+', 0o600)
    } catch (error) {
      remove()
      throw error
    }
    // Windows keeps the name of a file that is open.
    if (process.platform !== 'win32') {
      remove()
      return new TranscriptPageStore(file, () => {})
    }
    const store = new TranscriptPageStore(file, () => {
      process.off('exit', leave)
      remove()
    })
    const leave = () => {
      try {
        store.close()
      } catch {
        /* The system clears its temporary files. */
      }
    }
    process.once('exit', leave)
    return store
  }

  write(doc: number, part: number, bytes: Uint8Array) {
    const parts = this.docs.get(doc) ?? new Map<number, Extent>()
    if (parts.has(part)) throw new Error('Transcript page already stored')
    const extent = this.allocate(bytes.byteLength)
    try {
      for (let done = 0; done < bytes.byteLength;) done += writeSync(this.file, bytes, done, bytes.byteLength - done, extent.at + done)
    } catch (error) {
      this.reclaim(extent)
      throw error
    }
    parts.set(part, extent)
    this.docs.set(doc, parts)
  }

  read(doc: number, part: number) {
    const extent = this.docs.get(doc)?.get(part)
    if (!extent) throw new Error('Transcript page missing')
    const bytes = new Uint8Array(extent.size)
    for (let done = 0; done < extent.size;) {
      const count = readSync(this.file, bytes, done, extent.size - done, extent.at + done)
      if (!count) throw new Error('Transcript page cut short')
      done += count
    }
    return bytes
  }

  release(doc: number) {
    for (const extent of this.docs.get(doc)?.values() ?? []) this.reclaim(extent)
    this.docs.delete(doc)
  }

  close() {
    if (this.closed) return
    this.closed = true
    closeSync(this.file)
    this.discard()
  }

  private allocate(size: number): Extent {
    const index = this.free.findIndex((gap) => gap.size >= size)
    if (index < 0) {
      this.end += size
      return { at: this.end - size, size }
    }
    const gap = this.free[index]!
    if (gap.size === size) this.free.splice(index, 1)
    else this.free[index] = { at: gap.at + size, size: gap.size - size }
    return { at: gap.at, size }
  }

  private reclaim({ at, size }: Extent) {
    if (!size) return
    let index = this.free.findIndex((gap) => gap.at > at)
    if (index < 0) index = this.free.length
    const before = this.free[index - 1]
    const after = this.free[index]
    const joinsBefore = before && before.at + before.size === at
    const joinsAfter = after && at + size === after.at
    const start = joinsBefore ? before.at : at
    const stop = joinsAfter ? after.at + after.size : at + size
    this.free.splice(joinsBefore ? index - 1 : index, Number(!!joinsBefore) + Number(!!joinsAfter), { at: start, size: stop - start })
    const last = this.free.at(-1)!
    if (last.at + last.size !== this.end) return
    this.free.pop()
    this.end = last.at
    ftruncateSync(this.file, this.end)
  }
}
