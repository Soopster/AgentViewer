/** Keep the first change visible, even when a patch includes a long preamble. */
export function streamDiffWindow(firstChange: number, detailed: boolean) {
  const start = Math.max(0, firstChange - (detailed ? 3 : 2))
  return { start, end: start + (detailed ? 14 : 7) }
}
