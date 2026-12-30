import { addDefaultParsers } from '@opentui/core'
import type { FiletypeParserOptions } from '@opentui/core'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CODE_LANGUAGES } from '../../lib/codeLanguages'

let registered = false

/**
 * Code inside code: which of a grammar's nodes, found by its `injections.scm`, hold another language.
 * OpenTUI tells them apart by node type alone, so a `<style>` beside a `<script>` stays plain.
 */
const EMBEDDED: Record<string, Record<string, string>> = {
  astro: { frontmatter_js_block: 'typescript', raw_text: 'typescript', attribute_js_expr: 'typescript', permissible_text: 'typescript' },
  dockerfile: { shell_command: 'bash' },
  eex: { expression: 'elixir', partial_expression: 'elixir' },
  heex: { expression_value: 'elixir', partial_expression_value: 'elixir', ending_expression_value: 'elixir' },
  html: { raw_text: 'typescript' },
  make: { shell_text: 'bash', shell_command: 'bash' },
  markdown: { inline: 'markdown_inline', pipe_table_cell: 'markdown_inline' },
  php: { text: 'html' },
  svelte: { raw_text: 'typescript', svelte_raw_text: 'typescript' },
  vue: { raw_text: 'typescript' },
}

/** What the word after a Markdown code fence means. */
const INFO_STRINGS = Object.fromEntries(
  Object.entries(CODE_LANGUAGES).flatMap(([filetype, words]) => [filetype, ...words.split(' ').filter(Boolean)].map((word) => [word, filetype])),
)

function assetPath(dir: string, filename: string): string {
  // The desktop app's compiled program has no files beside it. It runs in the web server's folder,
  // where scripts/desktopResources.ts puts them, the parsers compressed.
  if (/\$bunfs|~BUN/.test(import.meta.url)) return join(process.cwd(), 'tui/tree-sitter-assets', dir, filename.endsWith('.wasm') ? `${filename}.zst` : filename)
  return fileURLToPath(new URL(`../tree-sitter-assets/${dir}/${filename}`, import.meta.url))
}

function parser(filetype: string, words: string): FiletypeParserOptions {
  const embedded = EMBEDDED[filetype]
  return {
    filetype,
    aliases: words.split(' ').filter(Boolean),
    queries: {
      highlights: [assetPath(filetype, 'highlights.scm')],
      injections: embedded && [assetPath(filetype, 'injections.scm')],
    },
    wasm: assetPath(filetype, `tree-sitter-${filetype}.wasm`),
    injectionMapping: embedded && { nodeTypes: embedded, infoStringMap: INFO_STRINGS },
  }
}

export function registerExtraTreeSitterParsers(): void {
  if (registered) return
  registered = true
  addDefaultParsers([...Object.entries(CODE_LANGUAGES), ['markdown_inline', ''] as const].map(([filetype, words]) => parser(filetype, words)))
}
