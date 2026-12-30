// Code colours as a computer sends them to the phone, which cannot run the tokenizer: Hermes has no WebAssembly.
// They say what a piece of code is, and the phone picks the colour from its theme. No imports: both ends use this.

export const CODE_KINDS = ['keyword', 'string', 'number', 'comment', 'type', 'function', 'property', 'removed', 'added'] as const
export type CodeKind = (typeof CODE_KINDS)[number]
/** Triples of start, end and index into `CODE_KINDS`, in order. What is not covered is plain. */
export type CodeRuns = number[]

/** Per request. A longer block is left plain. */
export const MAX_CODE_BLOCKS = 40
export const MAX_CODE_CHARS = 20_000

const KIND_BY_SCOPE: Record<string, CodeKind> = {
  keyword: 'keyword',
  preproc: 'keyword',
  'variable.special': 'keyword',
  tag: 'keyword',
  selector: 'keyword',
  title: 'keyword',
  string: 'string',
  'text.literal': 'string',
  link_uri: 'string',
  number: 'number',
  boolean: 'number',
  constant: 'number',
  enum: 'number',
  variant: 'number',
  comment: 'comment',
  type: 'type',
  constructor: 'type' as const,
  namespace: 'type',
  function: 'function',
  attribute: 'property',
  property: 'property',
  label: 'property',
  'diff.minus': 'removed',
  'diff.plus': 'added',
}

function kindOf(scope: string | undefined): number {
  for (let name = scope ?? ''; name; name = name.slice(0, Math.max(0, name.lastIndexOf('.')))) {
    const kind = KIND_BY_SCOPE[name]
    if (kind) return CODE_KINDS.indexOf(kind)
  }
  return -1
}

export function codeRuns(lines: ReadonlyArray<ReadonlyArray<{ content: string; offset: number; scope?: string }>>): CodeRuns {
  const runs: CodeRuns = []
  for (const line of lines)
    for (const { content, offset, scope } of line) {
      const kind = kindOf(scope)
      if (kind < 0) continue
      if (runs.at(-1) === kind && runs.at(-2) === offset) runs[runs.length - 2] = offset + content.length
      else runs.push(offset, offset + content.length, kind)
    }
  return runs
}
