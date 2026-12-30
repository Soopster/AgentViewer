import type { ThreadedMessage } from '../../lib/threading'
import { canonicalToolName } from '../format/tools'
import { codexPromptId } from '../../lib/composerTranscript'
import { projectTaskMessage } from '../../lib/taskRegistry'
import { findSessionPullRequest, type SessionPullRequest } from '../../lib/github/sessionPr'
import { documentArray, getRow, heldPieceBytes, joinPieces, type PagePart, type Piece } from './documentPieces'

type TaskRows = [number, ThreadedMessage][]
// Hashes only rule out pages. Always check the original ID and owner on a hit.
function idHash(id: string) {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash, 31) + id.charCodeAt(i)
  return hash >>> 0
}

export function threadHeaders(rows: ThreadedMessage[]) {
  const ids = rows.map((row) => idHash(row.uuid))
  for (const row of rows) {
    const alias = codexPromptId(row)
    if (alias) ids.push(idHash(alias))
  }
  return { tasks: threadTasks(rows), ids: Uint32Array.from(ids) }
}
type Headers = ReturnType<typeof threadHeaders>
export type ThreadPart = PagePart<ThreadedMessage, Headers>
type Detail = { threadedMessages: ThreadedMessage[] }
const documents = new WeakMap<Detail, ThreadDocument>()
const views = new WeakMap<ThreadedMessage[], ThreadDocument>()
export const threadDocumentMetrics = { compatibilityViews: 0 }

// Keep aliased tools in their original order for the live active-form formatter.
function activeFormTool(name: string) {
  const canonical = canonicalToolName(name)
  return canonical === 'TaskCreate' || canonical === 'TaskUpdate'
}

function threadTasks(rows: ThreadedMessage[]) {
  const tasks: TaskRows = []
  rows.forEach((row, i) => {
    const projected = projectTaskMessage(row, activeFormTool)
    if (projected.blocks.length) tasks.push([i, projected])
  })
  return tasks
}

// A deferred card may outlive the thread. Give it only its own page.
class ToolSource {
  constructor(
    private page: ThreadPart['page'],
    private index: number,
  ) {}
  get blocks() {
    return getRow(this.page, this.index).blocks
  }
}

export class ThreadDocument {
  private view?: WeakRef<ThreadedMessage[]>
  private tasks?: ThreadedMessage[]
  private constructor(
    readonly length: number,
    private pieces: Piece<ThreadedMessage, Headers>[],
    private pullRequest?: SessionPullRequest | null,
  ) {}

  static build(
    fresh: ThreadedMessage[],
    parts: ThreadPart[],
    previous?: ThreadDocument,
    prefix = 0,
    suffixOnly = false,
    pullRequest?: SessionPullRequest | null,
  ) {
    const length = suffixOnly ? prefix + fresh.length : fresh.length
    const shared = previous ? Math.min(previous.length, prefix, length) : 0
    if (previous && previous.length === shared && shared === length) return previous
    return new ThreadDocument(length, joinPieces(fresh, parts, previous?.pieces ?? [], shared, suffixOnly), pullRequest)
  }

  linkedPr() {
    if (this.pullRequest === undefined) this.pullRequest = findSessionPullRequest(this.array())
    return this.pullRequest
  }

  taskRows() {
    if (this.tasks) return this.tasks
    const rows: ThreadedMessage[] = []
    for (const part of this.pieces) {
      if ('rows' in part) {
        for (const [, message] of threadTasks(part.rows)) rows.push(message)
      } else {
        for (const [offset, message] of part.page.headers.tasks) {
          if (offset >= part.offset && offset < part.offset + part.count) rows.push(message)
        }
      }
    }
    return (this.tasks = rows)
  }

  get heldBytes() {
    return heldPieceBytes(this.pieces)
  }

  get paged() {
    return this.pieces.some((piece) => 'page' in piece)
  }

  *matchingRows(ids: ReadonlySet<string>) {
    if (!ids.size) return
    const hashes = Array.from(ids, idHash)
    for (const part of this.pieces) {
      if ('page' in part && !hashes.some((hash) => part.page.headers.ids.includes(hash))) continue
      const rows = 'rows' in part ? part.rows : part.page.read()
      const offset = 'rows' in part ? 0 : part.offset
      for (let i = offset; i < offset + part.count; i++) {
        const row = rows[i]!
        const alias = codexPromptId(row)
        if (ids.has(row.uuid) || (alias && ids.has(alias))) yield row
      }
    }
  }

  toolSource(index: number) {
    let lo = 0,
      hi = this.pieces.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      const piece = this.pieces[mid]!
      if (index < piece.start) hi = mid
      else if (index >= piece.start + piece.count) lo = mid + 1
      else return 'rows' in piece ? piece.rows[index - piece.start] : new ToolSource(piece.page, piece.offset + index - piece.start)
    }
  }

  // Only explicit consumers such as export and variant formatting need
  // a full array. Keep identity while in use and release it after the read.
  array() {
    const only = this.pieces[0]
    if (this.pieces.length === 1 && only && 'rows' in only) {
      views.set(only.rows, this)
      return only.rows
    }
    const held = this.view?.deref()
    if (held) return held
    if (this.length) threadDocumentMetrics.compatibilityViews++
    const rows = documentArray(this.length, this.pieces)
    this.view = new WeakRef(rows)
    views.set(rows, this)
    return rows
  }
}

export function threadIdentity(rows: ThreadedMessage[] | ThreadDocument) {
  return Array.isArray(rows) ? (views.get(rows) ?? rows) : rows
}

export function threadDocument(detail: Detail) {
  const existing = documents.get(detail)
  if (existing) return existing
  const rows = detail.threadedMessages
  let doc = views.get(rows)
  if (!doc) {
    doc = ThreadDocument.build(rows, [])
    views.set(rows, doc)
  }
  return doc
}

export function withThreadDocument<T extends object>(detail: T, document: ThreadDocument): T & Detail {
  const result = Object.defineProperty(detail, 'threadedMessages', {
    enumerable: true,
    configurable: true,
    get: () => document.array(),
  }) as T & Detail
  documents.set(result, document)
  return result
}
