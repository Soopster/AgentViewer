import { documentArray, getRow, heldPieceBytes, joinPieces, type Piece, type PagePart } from './documentPieces'
import type { SessionMessage } from '../../lib/types'
import { isCompactionSummary } from '../../lib/earlierHistory'
import {
  sessionMessageFingerprint,
  checkpointRange,
  durableCheckpoint,
  persistedTurnProgress,
  installDurableCheckpoint,
  seedAppendedMessages,
  advanceDurableCheckpoint,
} from './messageFingerprint'

// Keep just enough information to answer common metadata queries without
// decoding source. Retain the model and usage in order (including duplicates)
// so the shared pricing code still handles provider IDs and fallback models.
type UsageRow = { type: 'assistant'; message: { id?: unknown; model?: unknown; usage: unknown } }
export type RawHeaders = {
  count: number
  prompts: [number, string][]
  owner: string | null
  priced: [number, UsageRow][]
  compactions: number[]
}

export function rawHeaders(rows: SessionMessage[]): RawHeaders {
  const priced: RawHeaders['priced'] = []
  let owner: string | null = ''
  const prompts: RawHeaders['prompts'] = []
  const compactions: number[] = []
  rows.forEach((row, index) => {
    if (row.session_id) {
      if (owner === '') owner = row.session_id
      else if (owner !== row.session_id) owner = null
    }
    const { id, model, usage } = row.message as { id?: unknown; model?: unknown; usage?: unknown }
    if (row.type === 'assistant' && usage) priced.push([index, { type: 'assistant', message: { id, model, usage } }])
    if (row.type === 'user' && row.parent_tool_use_id == null) prompts.push([index, row.uuid])
    if (isCompactionSummary(row)) compactions.push(index)
  })
  return { count: rows.length, prompts, owner, priced, compactions }
}

export type RawPart = PagePart<SessionMessage, RawHeaders>
type Detail = { rawMessages: SessionMessage[] }
type Checkpoint = ReturnType<typeof durableCheckpoint>
const documents = new WeakMap<Detail, RawDocument>()
export const rawDocumentMetrics = { compatibilityViews: 0 }
const views = new WeakMap<readonly SessionMessage[], RawDocument>()

// A document owns page locators and the hot suffix. It never points back
// at older documents. Even a mid-page rewind shares only the surviving pages.
export class RawDocument {
  private view?: WeakRef<SessionMessage[]>
  private constructor(
    readonly length: number,
    private pieces: Piece<SessionMessage, RawHeaders>[],
    private durable?: Checkpoint,
  ) {}
  get checkpoint() {
    return this.durable
  }
  get heldBytes() {
    return heldPieceBytes(this.pieces)
  }

  static build(fresh: SessionMessage[], parts: RawPart[], previous?: RawDocument, prefix = 0, suffixOnly = false, checkpoint?: Checkpoint) {
    const length = suffixOnly ? prefix + fresh.length : fresh.length
    const shared = previous ? Math.min(prefix, length, previous.length) : 0
    if (previous && shared === length && shared === previous.length) return previous
    const pieces = joinPieces(fresh, parts, previous?.pieces ?? [], shared, suffixOnly)
    if (!checkpoint && previous?.checkpoint && previous.length === shared && !parts.length) {
      checkpoint = advanceDurableCheckpoint(previous.checkpoint, fresh, suffixOnly ? 0 : shared)
    }
    const doc = new RawDocument(length, pieces, checkpoint)
    if (!checkpoint && previous && previous.length === shared && !parts.length && pieces.length === 1 && 'rows' in pieces[0]!) {
      seedAppendedMessages(previous.array(), doc.array(), shared)
    }
    return doc
  }

  at(index: number) {
    if (index < 0 || index >= this.length) return undefined
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const part = this.pieces[i]!
      if (index < part.start) continue
      const offset = index - part.start
      return 'rows' in part ? part.rows[offset] : getRow(part.page, part.offset + offset)
    }
  }

  array(): SessionMessage[] {
    const only = this.pieces[0]
    if (this.pieces.length === 1 && only && 'rows' in only) {
      if (this.checkpoint) installDurableCheckpoint(only.rows, this.checkpoint)
      return only.rows
    }
    const held = this.view?.deref()
    if (held) return held
    if (this.length) rawDocumentMetrics.compatibilityViews++
    const rows = documentArray(this.length, this.pieces)
    if (this.checkpoint) installDurableCheckpoint(rows, this.checkpoint)
    this.view = new WeakRef(rows)
    views.set(rows, this)
    return rows
  }

  private full?: Checkpoint

  private sequence(kind: 'full' | 'durable'): Checkpoint {
    const durable = this.durable
    if (durable && (kind === 'durable' || !durable.hasEphemeral)) return durable
    if (this.full && (kind === 'full' || !this.full.hasEphemeral)) return this.full
    let state: Checkpoint | undefined
    for (const part of this.pieces) {
      state = 'rows' in part ? checkpointRange(part.rows, kind, 0, part.count, state) : checkpointRange(part.page.read(), kind, part.offset, part.count, state)
    }
    this[kind] = state ?? durableCheckpoint([])
    return this[kind]
  }

  private lastFingerprint() {
    if (this.full) return this.full.summary.lastFingerprint
    if (this.durable && !this.durable.hasEphemeral) return this.durable.summary.lastFingerprint
    return this.length ? sessionMessageFingerprint(this.at(this.length - 1)) : null
  }

  sameMessages(other: RawDocument) {
    if (this === other) return true
    if (this.length !== other.length || this.lastFingerprint() !== other.lastFingerprint()) return false
    return this.sequence('full').summary.sequenceFingerprint === other.sequence('full').summary.sequenceFingerprint
  }

  /** Compacted since the turn began: the transcript starts again, so every row in it is newer. */
  private since(baseline: number) {
    return this.sequence('durable').summary.count < baseline && this.compacted ? 0 : baseline
  }

  progress(baseline: number) {
    return persistedTurnProgress(this.sequence('durable'), this.since(baseline))
  }

  recentUserIds(baseline: number) {
    const count = this.sequence('durable').summary.count
    const ids = new Set<string>()
    let remaining = count - this.since(baseline)
    for (let i = this.length - 1; remaining > 0 && i >= 0; i--) {
      const row = this.at(i)!
      if (row.ephemeral === true) continue
      remaining--
      if (row.type === 'user') ids.add(row.uuid)
    }
    return ids
  }

  pricingRows() {
    const result: (SessionMessage | UsageRow)[] = []
    for (const part of this.pieces) {
      if ('rows' in part) {
        for (const row of part.rows) result.push(row)
      } else {
        for (const [index, row] of part.page.headers.priced) {
          if (index >= part.offset && index < part.offset + part.count) result.push(row)
        }
      }
    }
    return result
  }

  private compactedAnswer?: boolean

  /** Whether a compaction summary is in it. Every open asks, so it must not decode the pages. */
  get compacted() {
    return (this.compactedAnswer ??= this.pieces.some((part) =>
      'rows' in part
        ? part.rows.some(isCompactionSummary)
        : part.page.headers.compactions.some((index) => index >= part.offset && index < part.offset + part.count),
    ))
  }

  belongsTo(id: string) {
    for (const part of this.pieces) {
      if ('rows' in part) {
        if (part.rows.some((row) => row.session_id && row.session_id !== id)) return false
      } else {
        const { owner, count } = part.page.headers
        if (owner === '' || owner === id) continue
        if (count === part.count) return false
        for (let i = 0; i < part.count; i++) {
          const row = getRow(part.page, part.offset + i)
          if (row.session_id && row.session_id !== id) return false
        }
      }
    }
    return true
  }

  *matchingPrompts(uuid: string) {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const part = this.pieces[i]!
      if ('rows' in part) {
        for (let j = part.count - 1; j >= 0; j--) if (part.rows[j]!.uuid === uuid) yield part.rows[j]!
      } else {
        const prompts = part.page.headers.prompts
        for (let j = prompts.length - 1; j >= 0; j--) {
          const [offset, id] = prompts[j]!
          if (id === uuid && offset >= part.offset && offset < part.offset + part.count) yield getRow(part.page, offset)
        }
      }
    }
  }
}

export function* matchingPrompts(rows: readonly SessionMessage[], uuid: string) {
  const document = views.get(rows)
  if (document) yield* document.matchingPrompts(uuid)
  else for (let i = rows.length - 1; i >= 0; i--) if (rows[i]!.uuid === uuid) yield rows[i]!
}

export function rawDocument(detail: Detail) {
  const existing = documents.get(detail)
  if (existing) return existing
  const rows = detail.rawMessages
  let source = views.get(rows)
  if (!source) {
    source = RawDocument.build(rows, [])
    views.set(rows, source)
  }
  return source
}

export function withRawDocument<T extends object>(detail: T, document: RawDocument): T & Detail {
  const result = Object.defineProperty(detail, 'rawMessages', {
    enumerable: true,
    configurable: true,
    get: () => document.array(),
  }) as T & Detail
  documents.set(result, document)
  return result
}
