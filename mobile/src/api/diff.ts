// Changes to a file as lines a native view can draw. No Nitro imports: the smoke runs it under Bun.

/** What a line is. The native view in Modules/AppPlatform/ios/HybridCodeView.swift reads the same numbers. */
export const LINE = { same: 0, added: 1, removed: 2, hunk: 3 } as const
export type DiffLines = { text: string; kinds: number[]; /** Each line's number, 0 for one without. */ numbers: number[] }

/** Lines of a patch without their marks. What comes before the first hunk names the file, which is said elsewhere. */
export function patchLines(patch: string): DiffLines {
  const text: string[] = [],
    kinds: number[] = [],
    numbers: number[] = []
  let before = 0,
    after = 0,
    inside = false
  for (const line of patch.replace(/\n$/, '').split('\n')) {
    const hunk = /^@@+ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@+ ?(.*)$/.exec(line)
    if (hunk || line.startsWith('@@')) {
      inside = true
      before = Number(hunk?.[1] ?? 0)
      after = Number(hunk?.[2] ?? 0)
      text.push(hunk ? hunk[3] || `Line ${after}` : line.replace(/^@@ ?/, '') || '⋯')
      kinds.push(LINE.hunk)
      numbers.push(0)
      continue
    }
    if (!inside || line.startsWith('\\')) continue
    const kind = line[0] === '+' ? LINE.added : line[0] === '-' ? LINE.removed : LINE.same
    text.push(line.slice(1))
    kinds.push(kind)
    numbers.push(kind === LINE.removed ? before : after)
    if (kind !== LINE.added && before) before++
    if (kind !== LINE.removed && after) after++
  }
  return { text: text.join('\n'), kinds, numbers }
}

/** One text put in place of another. Lines they begin and end with alike are shown once. */
export function replacedLines(before: string, after: string): DiffLines {
  const old = before === '' ? [] : before.replace(/\n$/, '').split('\n'),
    now = after === '' ? [] : after.replace(/\n$/, '').split('\n')
  let start = 0,
    end = 0
  while (start < old.length && start < now.length && old[start] === now[start]) start++
  while (end < old.length - start && end < now.length - start && old.at(-1 - end) === now.at(-1 - end)) end++
  const parts: Array<[string[], number]> = [
    [old.slice(0, start), LINE.same],
    [old.slice(start, old.length - end), LINE.removed],
    [now.slice(start, now.length - end), LINE.added],
    [end ? old.slice(-end) : [], LINE.same],
  ]
  const kinds = parts.flatMap(([lines, kind]) => lines.map(() => kind))
  return { text: parts.flatMap(([lines]) => lines).join('\n'), kinds, numbers: [] }
}

/** Marked lines without hunks, as an approval carries them. Null when it is not that either. */
export function markedLines(text: string): DiffLines | null {
  if (/^@@/m.test(text)) return patchLines(text)
  const lines = text.replace(/\n$/, '').split('\n')
  if (!lines.every((line) => /^[-+ ]/.test(line)) || !lines.some((line) => line[0] !== ' ')) return null
  const added = lines.findIndex((line) => line[0] === '+')
  // Some write a space after the sign. It is not part of the code.
  const mark = lines.every((line) => /^[-+]( |$)/.test(line)) ? 2 : 1
  const side = (part: string[]) => part.map((line) => line.slice(mark)).join('\n')
  // All of the old and then all of the new: what both have need not be shown twice.
  if (added > 0 && lines.slice(0, added).every((line) => line[0] === '-') && lines.slice(added).every((line) => line[0] === '+'))
    return replacedLines(side(lines.slice(0, added)), side(lines.slice(added)))
  return { text: side(lines), kinds: lines.map((line) => (line[0] === '+' ? LINE.added : line[0] === '-' ? LINE.removed : LINE.same)), numbers: [] }
}

/** Pieces of at most `most` lines, so a list only ever holds the ones on screen. */
export function pieces({ text, kinds, numbers }: DiffLines, most: number): DiffLines[] {
  const lines = text.split('\n')
  const cut: DiffLines[] = []
  for (let at = 0; at < lines.length; at += most)
    cut.push({ text: lines.slice(at, at + most).join('\n'), kinds: kinds.slice(at, at + most), numbers: numbers.slice(at, at + most) })
  return cut
}

const string = (value: unknown): string | null => (typeof value === 'string' ? value : null)
/** What a call that edits files does to them, when its input says. */
export function editsOf(input: Record<string, unknown>): { path: string; diff: DiffLines } | null {
  const path = string(input.file_path) ?? string(input.path) ?? string(input.filePath) ?? ''
  const patch =
    string(input.patch) ?? string(input.patchText) ?? string(input.diff) ?? (string(input.input)?.includes('*** Begin Patch') ? string(input.input) : null)
  if (patch && /^@@/m.test(patch))
    return {
      path: path || (/^\*\*\* (?:Update|Add) File: (.+)$/m.exec(patch)?.[1] ?? /^\+\+\+ (?:b\/)?(.+)$/m.exec(patch)?.[1] ?? ''),
      diff: patchLines(patch),
    }
  if (!path) return null
  const edits = Array.isArray(input.edits) ? (input.edits as Record<string, unknown>[]) : [input]
  const parts: DiffLines[] = []
  for (const edit of edits) {
    const before = string(edit?.old_string) ?? string(edit?.oldString) ?? string(edit?.oldText)
    const after = string(edit?.new_string) ?? string(edit?.newString) ?? string(edit?.newText)
    if (before === null || after === null) continue
    if (parts.length) parts.push({ text: '⋯', kinds: [LINE.hunk], numbers: [] })
    parts.push(replacedLines(before, after))
  }
  const written = parts.length ? null : string(input.content)
  if (written !== null) parts.push(replacedLines('', written))
  if (!parts.length) return null
  return { path, diff: { text: parts.map((part) => part.text).join('\n'), kinds: parts.flatMap((part) => part.kinds), numbers: [] } }
}
