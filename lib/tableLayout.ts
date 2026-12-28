/** Past this many characters a column wraps without becoming hard to read. */
const COMFORTABLE_COLUMN = 24

/** Whether a grid of columns this wide (in characters) stays readable in the space there is. */
export function tableFits(widths: readonly number[], available: number, gap = 3): boolean {
  return widths.reduce((sum, width) => sum + Math.min(width, COMFORTABLE_COLUMN) + gap, 0) <= available
}
