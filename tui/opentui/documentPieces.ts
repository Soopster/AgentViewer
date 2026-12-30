import { transcriptRowBytes } from './transcriptPayloadSize'

export type PagePart<T, H> = {
  start: number
  count: number
  offset: number
  page: { headers: H; read: () => T[]; held?: WeakRef<T & object>[] }
}
export type Piece<T, H> = PagePart<T, H> | { start: number; count: number; rows: T[] }

/** What a paged row leaves here: its headers and locator. The page itself is in the pool, which has its own limit. */
const PAGED_ROW_BYTES = 128
export function heldPieceBytes<T extends object, H>(pieces: Piece<T, H>[]) {
  let bytes = 0
  for (const piece of pieces) bytes += 'rows' in piece ? transcriptRowBytes(piece.rows) : piece.count * PAGED_ROW_BYTES
  return bytes
}

// Prefix and suffix may both end in the middle of a page. Keep the
// surviving spans, never the parent document or the sparse wire array.
export function joinPieces<T, H>(fresh: T[], parts: PagePart<T, H>[], previous: Piece<T, H>[], shared: number, suffixOnly: boolean) {
  const pieces: Piece<T, H>[] = []
  function hot(start: number, rows: T[]) {
    if (!rows.length) return
    const last = pieces.at(-1)
    if (last && 'rows' in last) {
      last.rows = last.rows.concat(rows)
      last.count += rows.length
    } else pieces.push({ start, count: rows.length, rows })
  }
  if (shared) {
    for (const part of previous) {
      if (part.start >= shared) break
      const count = Math.min(part.count, shared - part.start)
      if ('page' in part) pieces.push({ ...part, count })
      else hot(part.start, count === part.count ? part.rows : part.rows.slice(0, count))
    }
  }
  const shift = suffixOnly ? shared : 0
  let cursor = shared - shift
  for (const part of parts) {
    const end = part.start + part.count
    if (end <= cursor) continue
    if (part.start > cursor) hot(cursor + shift, fresh.slice(cursor, part.start))
    const start = Math.max(cursor, part.start)
    pieces.push({ start: start + shift, count: end - start, offset: start - part.start, page: part.page })
    cursor = end
  }
  if (cursor < fresh.length) hot(cursor + shift, cursor ? fresh.slice(cursor) : fresh)
  return pieces
}

export function getRow<T extends object, H>(page: PagePart<T, H>['page'], index: number) {
  const held = page.held?.[index]?.deref()
  if (held) return held
  const value = page.read()[index]!
  page.held ??= []
  page.held[index] = new WeakRef(value)
  return value
}

// Preserve real array indexing, iteration and structured clone for existing
// plugins. Accessors retain only a page and offset, never the old delivery.
function rowGetter<T extends object, H>(page: PagePart<T, H>['page'], offset: number) {
  return () => getRow(page, offset)
}

export function documentArray<T extends object, H>(length: number, pieces: Piece<T, H>[]) {
  const rows = new Array<T>(length)
  for (const part of pieces) {
    if ('rows' in part) {
      for (let i = 0; i < part.count; i++) rows[part.start + i] = part.rows[i]!
    } else {
      for (let i = 0; i < part.count; i++)
        Object.defineProperty(rows, part.start + i, {
          enumerable: true,
          configurable: true,
          get: rowGetter(part.page, part.offset + i),
        })
    }
  }
  return rows
}
