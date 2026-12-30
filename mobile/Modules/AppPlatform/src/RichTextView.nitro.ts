import { iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/RichTextView'

/**
 * Text whose parts look different and that a person can select. Nitro UI's own has one style for all of it.
 * iPhone only: Android has no implementation yet.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridRichTextView' } })
export declare class RichTextView extends View {
  public constructor()
  /** `runs` are fours: start, end, kind and value. See `RUN` in mobile/src/api/markdown.ts. Colours are 0xRRGGBBAA. */
  show(
    text: string,
    runs: number[],
    fontSize: number,
    lineHeight: number,
    bold: boolean,
    color: number,
    quiet: number,
    accent: number,
    codeBackground: number,
  ): void
  /** Receives the place of a tapped link among the text's links. */
  setOnLink(listener: ((at: number) => void) | undefined): void
  /** Offers to use selected text. Without it, a selection can only be copied, looked up or read aloud. */
  setOnUse(listener: ((text: string) => void) | undefined): void
}
