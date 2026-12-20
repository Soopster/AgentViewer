import { setTranscriptSearchLines, type TuiTranscriptCard, type deferredToolSummary } from '../format'

export type PackedBody = {
  bytes: Uint8Array
  lines: number
  summary?: ReturnType<typeof deferredToolSummary>
}

type Body = Pick<TuiTranscriptCard, 'expandedLines' | 'codeBlocks' | 'markdownContent'>
type PageBody = {
  lines: number
  chars?: number
  read: () => Body
  expanded?: WeakRef<Body['expandedLines']>
  code?: WeakRef<NonNullable<Body['codeBlocks']>>
}
const packed = new WeakMap<TuiTranscriptCard, PackedBody | PageBody>()

// Never decode a whole document on a property read. The worker caps each
// body independently and the renderer opens standalone packed cards once.
let decode: ((bytes: Uint8Array) => Body) | undefined
export async function prepareBodyDecoder() {
  if (decode) return
  // @ts-ignore Bun process-local serialization, only loaded for packed replies
  const { deserialize } = await import('bun:jsc')
  const codec = (globalThis as unknown as { Bun: { zstdDecompressSync(input: Uint8Array): Uint8Array } }).Bun
  decode = bytes => deserialize(codec.zstdDecompressSync(bytes))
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
  if (body.markdownContent !== undefined) Object.defineProperty(card, 'markdownContent', {
    configurable: true, writable: true, enumerable: true, value: body.markdownContent,
  })
  Object.defineProperties(card, {
    expandedLines: { configurable: true, writable: true, enumerable: true, value: page?.expanded?.deref() ?? body.expandedLines },
    codeBlocks: { configurable: true, writable: true, enumerable: true, value: page?.code?.deref() ?? body.codeBlocks },
  })
}
const properties: PropertyDescriptorMap = {
  expandedLines: {
    enumerable: true, configurable: true,
    get(this: TuiTranscriptCard) {
      const entry = packed.get(this)!
      if (!('read' in entry)) { materialize(this); return this.expandedLines }
      const held = entry.expanded?.deref()
      if (held) return held
      const lines = entry.read().expandedLines
      entry.expanded = new WeakRef(lines)
      return lines
    },
    set(this: TuiTranscriptCard, value) { materialize(this); this.expandedLines = value },
  },
  codeBlocks: {
    enumerable: true, configurable: true,
    get(this: TuiTranscriptCard) {
      const entry = packed.get(this)!
      if (!('read' in entry)) { materialize(this); return this.codeBlocks }
      const held = entry.code?.deref()
      if (held) return held
      const blocks = entry.read().codeBlocks
      if (blocks) entry.code = new WeakRef(blocks)
      return blocks
    },
    set(this: TuiTranscriptCard, value) { materialize(this); this.codeBlocks = value },
  },
}
const markdown: PropertyDescriptor = {
  enumerable: true, configurable: true,
  get(this: TuiTranscriptCard) { return (packed.get(this) as PageBody).read().markdownContent },
  set(this: TuiTranscriptCard, value) { materialize(this); this.markdownContent = value },
}
export function installPackedBody(card: TuiTranscriptCard, body: PackedBody | PageBody) {
  if ('read' in body && body.chars) Object.defineProperty(card, 'markdownContent', markdown)
  packed.set(card, body)
  setTranscriptSearchLines(card, searchLines)
  Object.defineProperties(card, properties)
}
export function packedLineCount(card: TuiTranscriptCard) { return packed.get(card)?.lines }

export function packedMarkdownLength(card: TuiTranscriptCard) {
  const entry = packed.get(card)
  return entry && 'read' in entry ? entry.chars : undefined
}
