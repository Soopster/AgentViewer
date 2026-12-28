import { iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/CodeView'

/**
 * Lines of code in a fixed-width face, which scroll sideways when they are long. As a diff, each line has its number and
 * a tint. iPhone only: Android has no implementation yet.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridCodeView' } })
export declare class CodeView extends View {
  public constructor()
  /**
   * `runs` are threes: start, end and colour. `kinds` and `numbers` have one entry a line, or none. See `LINE` in
   * mobile/src/api/diff.ts. With `wraps`, long lines continue below instead of scrolling. Colours are 0xRRGGBBAA.
   */
  show(text: string, runs: number[], kinds: number[], numbers: number[], fontSize: number, wraps: boolean): void
  setColors(text: number, quiet: number, added: number, removed: number, hunk: number): void
  /** Space beside the text, inside the tint. */
  inset: number
}
