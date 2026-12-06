// Grammar loading. Loaded on first parse, never at boot: web-tree-sitter and the wasm are only
// pulled in once an index is built or synced.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { CodeGraphLanguage } from './types'

type TsParser = import('web-tree-sitter').Parser
export type TsNode = import('web-tree-sitter').Node

const ASSETS = fileURLToPath(new URL('../../tui/tree-sitter-assets/', import.meta.url))
const GRAMMARS: Record<CodeGraphLanguage, string> = {
  typescript: 'typescript/tree-sitter-typescript.wasm',
  tsx: 'typescriptreact/tree-sitter-typescriptreact.wasm',
  javascript: 'javascript/tree-sitter-javascript.wasm',
  csharp: 'csharp/tree-sitter-csharp.wasm',
  python: 'python/tree-sitter-python.wasm',
  go: 'go/tree-sitter-go.wasm',
  rust: 'rust/tree-sitter-rust.wasm',
}

const EXTENSIONS: Record<string, CodeGraphLanguage> = {
  '.ts': 'typescript', '.mts': 'typescript', '.cts': 'typescript',
  '.tsx': 'tsx',
  '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'javascript',
  '.cs': 'csharp',
  '.py': 'python', '.pyi': 'python',
  '.go': 'go',
  '.rs': 'rust',
}

export function languageForPath(file: string): CodeGraphLanguage | null {
  return EXTENSIONS[path.extname(file).toLowerCase()] ?? null
}

let initialised: Promise<typeof import('web-tree-sitter')> | null = null
const parsers = new Map<CodeGraphLanguage, Promise<TsParser>>()

const loadModule = () => (initialised ??= import('web-tree-sitter').then(async module => { await module.Parser.init(); return module }))

async function parserFor(language: CodeGraphLanguage): Promise<TsParser> {
  let pending = parsers.get(language)
  if (!pending) {
    pending = loadModule().then(async ({ Parser, Language }) => {
      const parser = new Parser()
      parser.setLanguage(await Language.load(path.join(ASSETS, GRAMMARS[language])))
      return parser
    })
    parsers.set(language, pending)
    pending.catch(() => parsers.delete(language))
  }
  return pending
}

/** Parse `source`, hand the root to `use`, then free the tree (wasm memory is not garbage collected). */
export async function withParsedTree<T>(language: CodeGraphLanguage, source: string, use: (root: TsNode) => T): Promise<T> {
  const parser = await parserFor(language)
  const tree = parser.parse(source)
  if (!tree) throw new Error(`The ${language} grammar produced no tree`)
  try { return use(tree.rootNode) } finally { tree.delete() }
}
