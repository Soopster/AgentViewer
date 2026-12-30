import { setTranscriptSearchLines, type TuiTranscriptCard, type deferredToolSummary } from '../format'

export type PackedBody = {
  bytes: Uint8Array
  lines: number
  summary?: ReturnType<typeof deferredToolSummary>
}

export type PageBodyData = Pick<TuiTranscriptCard, 'expandedLines' | 'codeBlocks' | 'markdownContent' | 'editDiff' | 'images'>
// Only presence crosses with the card. The page retains the payload.
export const BODY_PATCH = 1
export const BODY_IMAGES = 2
const BODY_CODE = 4
const BODY_TEXT = 8

export function hasTranscriptText(lines: TuiTranscriptCard['lines']) {
  return lines.some((line) => {
    const text = line.text.trim()
    return text.length > 0 && text !== 'No visible content'
  })
}

export function pageBodyFields(body: PageBodyData) {
  return (
    (body.editDiff ? BODY_PATCH : 0) |
    (body.images?.length ? BODY_IMAGES : 0) |
    (body.codeBlocks?.length ? BODY_CODE : 0) |
    (hasTranscriptText(body.expandedLines) ? BODY_TEXT : 0)
  )
}

type PageBody = {
  lines: number
  chars?: number
  fields: number
  images?: WeakRef<NonNullable<PageBodyData['images']>>
  read: () => PageBodyData
  expanded?: WeakRef<PageBodyData['expandedLines']>
  code?: WeakRef<NonNullable<PageBodyData['codeBlocks']>>
}
const packed = new WeakMap<TuiTranscriptCard, PackedBody | PageBody>()

// Never decode a whole document on a property read. The worker caps each
// body independently and the renderer opens standalone packed cards once.
let decode: ((bytes: Uint8Array) => PageBodyData) | undefined
export async function prepareBodyDecoder() {
  if (decode) return
  // @ts-ignore Bun process-local serialization, only loaded for packed replies
  const { deserialize } = await import('bun:jsc')
  const codec = (globalThis as unknown as { Bun: { zstdDecompressSync(input: Uint8Array): Uint8Array } }).Bun
  decode = (bytes) => deserialize(codec.zstdDecompressSync(bytes))
}

function readBody(entry: PackedBody | PageBody) {
  return 'read' in entry ? entry.read() : decode!(entry.bytes)
}
function searchLines(card: TuiTranscriptCard) {
  const entry = packed.get(card)
  return entry ? readBody(entry).expandedLines : card.expandedLines
}
// A page is shared by many cards. Scrolling through a document must not
// permanently replace all its locators with expanded bodies. Preserve array
// identity while mounted. Explicit writes detach just the edited card.
function materialize(card: TuiTranscriptCard) {
  const entry = packed.get(card)!
  const body = readBody(entry)
  const page = 'read' in entry ? entry : undefined
  packed.delete(card)
  if (body.markdownContent !== undefined)
    Object.defineProperty(card, 'markdownContent', {
      configurable: true,
      writable: true,
      enumerable: true,
      value: body.markdownContent,
    })
  if (page && page.fields & BODY_PATCH)
    Object.defineProperty(card, 'editDiff', {
      configurable: true,
      writable: true,
      enumerable: true,
      value: body.editDiff,
    })
  if (page && page.fields & BODY_IMAGES)
    Object.defineProperty(card, 'images', {
      configurable: true,
      writable: true,
      enumerable: true,
      value: page?.images?.deref() ?? body.images,
    })
  Object.defineProperties(card, {
    expandedLines: { configurable: true, writable: true, enumerable: true, value: page?.expanded?.deref() ?? body.expandedLines },
    codeBlocks: { configurable: true, writable: true, enumerable: true, value: page?.code?.deref() ?? body.codeBlocks },
  })
}
const properties: PropertyDescriptorMap = {
  expandedLines: {
    enumerable: true,
    configurable: true,
    get(this: TuiTranscriptCard) {
      const entry = packed.get(this)!
      if (!('read' in entry)) {
        materialize(this)
        return this.expandedLines
      }
      const held = entry.expanded?.deref()
      if (held) return held
      const lines = entry.read().expandedLines
      entry.expanded = new WeakRef(lines)
      return lines
    },
    set(this: TuiTranscriptCard, value) {
      materialize(this)
      this.expandedLines = value
    },
  },
  codeBlocks: {
    enumerable: true,
    configurable: true,
    get(this: TuiTranscriptCard) {
      const entry = packed.get(this)!
      if (!('read' in entry)) {
        materialize(this)
        return this.codeBlocks
      }
      const held = entry.code?.deref()
      if (held) return held
      const blocks = entry.read().codeBlocks
      if (blocks) entry.code = new WeakRef(blocks)
      return blocks
    },
    set(this: TuiTranscriptCard, value) {
      materialize(this)
      this.codeBlocks = value
    },
  },
}
const patch: PropertyDescriptor = {
  enumerable: true,
  configurable: true,
  get(this: TuiTranscriptCard) {
    return (packed.get(this) as PageBody).read().editDiff
  },
  set(this: TuiTranscriptCard, value) {
    materialize(this)
    this.editDiff = value
  },
}
const images: PropertyDescriptor = {
  enumerable: true,
  configurable: true,
  get(this: TuiTranscriptCard) {
    const page = packed.get(this) as PageBody
    const held = page.images?.deref()
    if (held) return held
    const sources = page.read().images!
    page.images = new WeakRef(sources)
    return sources
  },
  set(this: TuiTranscriptCard, value) {
    materialize(this)
    this.images = value
  },
}
const markdown: PropertyDescriptor = {
  enumerable: true,
  configurable: true,
  get(this: TuiTranscriptCard) {
    return (packed.get(this) as PageBody).read().markdownContent
  },
  set(this: TuiTranscriptCard, value) {
    materialize(this)
    this.markdownContent = value
  },
}
export function installPackedBody(card: TuiTranscriptCard, body: PackedBody | PageBody) {
  if ('read' in body) {
    if (body.chars) Object.defineProperty(card, 'markdownContent', markdown)
    if (body.fields & BODY_PATCH) Object.defineProperty(card, 'editDiff', patch)
    if (body.fields & BODY_IMAGES) Object.defineProperty(card, 'images', images)
  }
  packed.set(card, body)
  setTranscriptSearchLines(card, searchLines)
  Object.defineProperties(card, properties)
}
export function packedLineCount(card: TuiTranscriptCard) {
  return packed.get(card)?.lines
}

export function packedMarkdownLength(card: TuiTranscriptCard) {
  const entry = packed.get(card)
  return entry && 'read' in entry ? entry.chars : undefined
}

// Presence tests run over the entire transcript during projection.
function pageFields(card: TuiTranscriptCard) {
  const entry = packed.get(card)
  return entry && 'fields' in entry ? entry.fields : undefined
}
export function hasCardPatch(card: TuiTranscriptCard) {
  return Boolean((pageFields(card) ?? 0) & BODY_PATCH || card.editDiff)
}
export function hasCardImages(card: TuiTranscriptCard) {
  return Boolean((pageFields(card) ?? 0) & BODY_IMAGES || card.images?.length)
}
export function hasCardCode(card: TuiTranscriptCard) {
  const fields = pageFields(card)
  return fields === undefined ? !!card.codeBlocks?.length : !!(fields & BODY_CODE)
}
export function hasExpandedContent(card: TuiTranscriptCard) {
  const fields = pageFields(card)
  return fields === undefined ? !!card.codeBlocks?.length || hasTranscriptText(card.expandedLines) : !!(fields & (BODY_CODE | BODY_TEXT))
}
