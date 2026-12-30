import { CodeView, RichTextView } from 'app-appplatform'
import { registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import type { DiffLines } from '../api/diff'
import type { Marked } from '../api/markdown'

/** `#rrggbb` or `#rrggbbaa` as the native views take it. */
export const packed = (color: string) => Number.parseInt(color.slice(1).padEnd(8, 'f').slice(0, 8), 16)

export type RichContent = Pick<Marked, 'text' | 'runs'> & {
  fontSize: number
  lineHeight: number
  bold: boolean
  color: string
  quiet: string
  accent: string
  ground: string
}
export type CodeContent = DiffLines & {
  runs: number[]
  fontSize: number
  wraps: boolean
  colors: { text: string; quiet: string; added: string; removed: string; hunk: string }
}

interface RichProps extends SharedViewProps {
  content: RichContent
}
interface CodeProps extends SharedViewProps {
  content: CodeContent
  inset?: number
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    BrumbyRichText: { view: RichTextView; props: RichProps }
    BrumbyCode: { view: CodeView; props: CodeProps }
  }
}

export const NativeRichText = registerView('BrumbyRichText', () => new RichTextView(), {
  ...viewPropsSetters,
  content: (view, { text, runs, fontSize, lineHeight, bold, color, quiet, accent, ground }) =>
    view.show(text, runs, fontSize, lineHeight, bold, packed(color), packed(quiet), packed(accent), packed(ground)),
})

export const NativeCode = registerView('BrumbyCode', () => new CodeView(), {
  ...viewPropsSetters,
  inset: (view, value) => {
    view.inset = value ?? 0
  },
  content: (view, { text, runs, kinds, numbers, fontSize, wraps, colors }) => {
    view.setColors(packed(colors.text), packed(colors.quiet), packed(colors.added), packed(colors.removed), packed(colors.hunk))
    view.show(text, runs, kinds, numbers, fontSize, wraps)
  },
})
