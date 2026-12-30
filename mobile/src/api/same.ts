/**
 * Whether two values say the same thing, by content. No Nitro imports: the smoke runs it under Bun.
 * Two functions count as the same, so one kept in a list row may only use that row's own fields, state
 * setters and stable events: the row goes on holding the first one it was given.
 */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a === 'function' && typeof b === 'function') return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>
  const names = Object.keys(left)
  return names.length === Object.keys(right).length && names.every((name) => name in right && same(left[name], right[name]))
}
