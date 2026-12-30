import type { LiveTokenizer, Theme } from '@pierre/highlights'
import { highlightsLexer } from '@/lib/codeLanguages'
import { editorSyntaxEdit } from '../tui/editorTextEdit'

export type EditorToken = { content: string; color?: string; fontStyle?: number }

/** One buffer's colours, kept in step with its text: an edit tokenizes again only from where it changed. */
export class LiveHighlight {
  private constructor(
    private readonly tokenizer: LiveTokenizer,
    private content: string,
    private starts: readonly number[],
  ) {}

  /** Null for a language Highlights has no lexer for, and where WebAssembly is unavailable. */
  static async open(options: {
    content: string
    starts: readonly number[]
    language: string
    theme: Theme
    range: readonly [number, number]
    onLater: (first: number, last: number) => void
  }): Promise<LiveHighlight | null> {
    try {
      const { LiveTokenizer, isSupportedLanguage } = await import('@pierre/highlights')
      const lang = highlightsLexer(options.language, isSupportedLanguage)
      if (!lang) return null
      const tokenizer = new LiveTokenizer({
        lang,
        theme: options.theme,
        code: options.content,
        renderRange: options.range,
        onDeferTokenize: (lines) => {
          let first = Infinity,
            last = -1
          for (const line of lines.keys()) {
            first = Math.min(first, line)
            last = Math.max(last, line)
          }
          if (last >= 0) options.onLater(first, last)
        },
      })
      return new LiveHighlight(tokenizer, options.content, options.starts)
    } catch {
      return null
    }
  }

  /**
   * The colours of lines `first` to `end` of `content`, tokenizing what changed since the last call. It works
   * from the text it holds, so asking twice, or for an earlier version, is safe. Null once it can no longer answer.
   */
  read(content: string, starts: readonly number[], first: number, end: number): EditorToken[][] | null {
    try {
      const edit = editorSyntaxEdit(this.content, content, this.starts)
      if (edit) {
        this.tokenizer.applyEdits(
          [
            {
              range: {
                start: { line: edit.startPosition.row, character: edit.startPosition.column },
                end: { line: edit.oldEndPosition.row, character: edit.oldEndPosition.column },
              },
              newText: content.slice(edit.startIndex, edit.newEndIndex),
            },
          ],
          { renderRange: [Math.min(first, starts.length), Math.min(end, starts.length)] },
        )
        this.content = content
        this.starts = starts
      }
      if (this.tokenizer.lineCount !== starts.length) return null
      const lines: EditorToken[][] = []
      for (let line = first; line < end; line++) lines.push(this.tokenizer.getLineTokens(line).tokens)
      return lines
    } catch {
      return null
    }
  }

  dispose() {
    this.tokenizer.dispose()
  }
}

export const sameTokens = (before: readonly EditorToken[], after: readonly EditorToken[]) =>
  before.length === after.length &&
  before.every((token, at) => token.content === after[at]!.content && token.color === after[at]!.color && token.fontStyle === after[at]!.fontStyle)
