// Small text helpers shared by the root and the surfaces extracted out of it.
// They were private to App.tsx; a surface that renders its own rows needs the
// same padding and truncation rules or it will not line up with the rest.

const runtime = globalThis as typeof globalThis & { Bun: { stringWidth(text: string): number } }
/**
 * Where the characters are that do not take one column: two (Chinese, Japanese, Korean, emoji), or none, such as an
 * accent written after its letter, which is how macOS spells file names. Other text is as wide as it is long.
 */
const MAYBE_WIDE = /[\u007f-\u009f\u00ad\u0300-\u036f\u0483-\u0489\u0591-\u1fff\u200b-\u200f\u2028-\u202e\u2060-\u206f\u20d0-\u20ff\u231a-\u2b55\u2c00-\uffff]/
const graphemes = new Intl.Segmenter()
/** The columns `value` takes on the screen. */
export const textWidth = (value: string): number => (MAYBE_WIDE.test(value) ? runtime.Bun.stringWidth(value) : value.length)

function fitWideText(value: string, width: number): string {
  const whole = runtime.Bun.stringWidth(value)
  if (whole <= width) return value + ' '.repeat(width - whole)
  let text = ''
  let used = 0
  for (const { segment } of graphemes.segment(value)) {
    const next = runtime.Bun.stringWidth(segment)
    if (used + next > width - 1) break
    text += segment
    used += next
  }
  return `${text}…${' '.repeat(width - 1 - used)}`
}

/** Pad to `width` columns, or truncate with an ellipsis so the row never wraps. */
export function fitText(value: string, width: number): string {
  if (width <= 0) return ''
  if (MAYBE_WIDE.test(value)) return fitWideText(value, width)
  if (value.length <= width) return value.padEnd(width, ' ')
  if (width === 1) return value.slice(0, 1)
  return `${value.slice(0, width - 1)}…`
}

/** Join the non-empty parts with the separator used across every meta line. */
export function joinMeta(parts: Array<string | null | undefined>): string {
  return parts.filter((part): part is string => Boolean(part && part.trim())).join('  ·  ')
}
