// Grammar loading. Loaded on first parse, never at boot: web-tree-sitter and the wasm are only
// pulled in once an index is built or synced.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { appRoot } from '../appRoot'
import type { CodeGraphLanguage } from './types'

type TsParser = import('web-tree-sitter').Parser
export type TsNode = import('web-tree-sitter').Node

// The relative path is a variable on purpose: a `new URL('…', import.meta.url)` (even via a constant) makes Turbopack try to bundle the
// directory and fail the whole web build. The assets are found at run time: next to this module (the TUI, scripts), else
// under the working directory (the Next server, where `outputFileTracingIncludes` carries them).
const ASSETS_RELATIVE = ['..', '..', 'tui', 'tree-sitter-assets']
const assetsDirectory = () => {
  const candidates = [path.join(/* turbopackIgnore: true */ appRoot(), 'tui/tree-sitter-assets')]
  try {
    candidates.unshift(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ...ASSETS_RELATIVE))
  } catch {
    /* a bundled module URL has no file path */
  }
  return candidates.find((candidate) => existsSync(path.join(candidate, 'csharp'))) ?? candidates[0]!
}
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
  '.ts': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.tsx': 'tsx',
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'javascript',
  '.cs': 'csharp',
  '.py': 'python',
  '.pyi': 'python',
  '.go': 'go',
  '.rs': 'rust',
}

export function languageForPath(file: string): CodeGraphLanguage | null {
  return EXTENSIONS[path.extname(file).toLowerCase()] ?? null
}

let initialised: Promise<typeof import('web-tree-sitter')> | null = null
const parsers = new Map<CodeGraphLanguage, Promise<TsParser>>()

const loadModule = () =>
  (initialised ??= import('web-tree-sitter').then(async (module) => {
    await module.Parser.init()
    return module
  }))

async function parserFor(language: CodeGraphLanguage): Promise<TsParser> {
  let pending = parsers.get(language)
  if (!pending) {
    pending = loadModule().then(async ({ Parser, Language }) => {
      const parser = new Parser()
      const file = path.join(/* turbopackIgnore: true */ assetsDirectory(), GRAMMARS[language])
      // The desktop app has them compressed.
      const packed = `${file}.zst`
      parser.setLanguage(
        await Language.load(existsSync(/* turbopackIgnore: true */ file) ? file : zlib.zstdDecompressSync(readFileSync(/* turbopackIgnore: true */ packed))),
      )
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
  try {
    return use(tree.rootNode)
  } finally {
    tree.delete()
  }
}
