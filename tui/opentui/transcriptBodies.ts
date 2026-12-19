import { setTranscriptSearchLines, type TuiTranscriptCard, type deferredToolSummary } from '../format'

export type PackedBody = {
  bytes: Uint8Array
  lines: number
  summary?: ReturnType<typeof deferredToolSummary>
}

type Body = Pick<TuiTranscriptCard, 'expandedLines' | 'codeBlocks'>
type PageBody = { lines: number; read: () => Body }
const packed = new WeakMap<TuiTranscriptCard, PackedBody | PageBody>()

// Never decode a whole document on a property read. The worker caps each
// body independently and the renderer only opens an individual card once.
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
function open(card: TuiTranscriptCard) {
  const body = readBody(packed.get(card)!)
  packed.delete(card)
  Object.defineProperties(card, {
    expandedLines: { configurable: true, writable: true, enumerable: true, value: body.expandedLines },
    codeBlocks: { configurable: true, writable: true, enumerable: true, value: body.codeBlocks },
  })
}
const properties: PropertyDescriptorMap = {
  expandedLines: {
    enumerable: true, configurable: true,
    get(this: TuiTranscriptCard) { open(this); return this.expandedLines },
    set(this: TuiTranscriptCard, value) { open(this); this.expandedLines = value },
  },
  codeBlocks: {
    enumerable: true, configurable: true,
    get(this: TuiTranscriptCard) { open(this); return this.codeBlocks },
    set(this: TuiTranscriptCard, value) { open(this); this.codeBlocks = value },
  },
}
export function installPackedBody(card: TuiTranscriptCard, body: PackedBody | PageBody) {
  packed.set(card, body)
  setTranscriptSearchLines(card, searchLines)
  Object.defineProperties(card, properties)
}
export function packedLineCount(card: TuiTranscriptCard) { return packed.get(card)?.lines }
