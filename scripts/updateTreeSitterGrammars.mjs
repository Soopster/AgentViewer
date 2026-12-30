#!/usr/bin/env node
// Updates the terminal app's syntax grammars: `npm run grammars:update [-- name…]`.
//
// nvim-treesitter pins a revision of every grammar and keeps a colour query that matches it. A grammar
// and a query from different places name different nodes, and then the whole language has no colour. This
// takes both from there, compiles the grammar, and rewrites the query to what OpenTUI understands.
//
// Needs git and tree-sitter's own tool (github.com/tree-sitter/tree-sitter/releases), on PATH or in
// TREE_SITTER. It runs no code of a grammar: only C is compiled, to WebAssembly.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { copyFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Language, Parser, Query } from 'web-tree-sitter'

const ASSETS = fileURLToPath(new URL('../tui/tree-sitter-assets', import.meta.url))
const NVIM = 'https://github.com/nvim-treesitter/nvim-treesitter'
const TOOL = process.env.TREE_SITTER || 'tree-sitter'

/** Our name for a language where nvim-treesitter has another. */
const THEIR_NAME = { csharp: 'c_sharp', typescriptreact: 'tsx' }
/** Keep the query that is here and update only the grammar: Neovim's hides the address of every link. */
const OWN_QUERY = new Set(['markdown', 'markdown_inline'])
/** Conditions OpenTUI ignores. A pattern that needs one would colour everything it was meant to narrow. */
const UNSUPPORTED = /#(?:any-)?(?:has-ancestor|has-parent|contains|cl-standard-macro|cl-standard-function|kind-eq)\?/

const run = (command, args, cwd) =>
  new Promise((resolve, reject) => {
    // A few grammars (zsh, llvm, gitcommit) keep the compiler busy for many minutes.
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000 })
    let out = ''
    child.stdout.on('data', (data) => {
      out += data
    })
    child.stderr.on('data', (data) => {
      out += data
    })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(`${command} ${args.join(' ')}: ${out.slice(-400)}`))))
  })

async function checkout(url, revision, dir) {
  mkdirSync(dir, { recursive: true })
  await run('git', ['init', '-q'], dir)
  await run('git', ['fetch', '-q', '--depth', '1', url, revision], dir)
  await run('git', ['-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD'], dir)
}

/** Every grammar nvim-treesitter knows, from its Lua table. */
export function parseCatalog(lua) {
  const catalog = {}
  for (const [, name, body] of lua.matchAll(/^ {2}(\w+) = \{\n(.*?)^ {2}\},/gms)) {
    const value = (key) => body.match(new RegExp(`\\b${key} = '([^']+)'`))?.[1]
    if (value('url')) catalog[name] = { url: value('url'), revision: value('revision'), location: value('location') }
  }
  return catalog
}

/** A Lua pattern as a JavaScript one. */
export function luaPattern(pattern) {
  const CLASSES = { a: 'A-Za-z', d: '0-9', l: 'a-z', s: '\\s', u: 'A-Z', w: 'A-Za-z0-9', x: 'A-Fa-f0-9', p: '!-\\/:-@\\[-`{-~' }
  let out = ''
  let set = false
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i]
    if (char === '%') {
      const next = pattern[++i]
      const known = CLASSES[next.toLowerCase()]
      if (!known) out += /[\w\s]/.test(next) ? next : `\\${next}`
      else if (next !== next.toLowerCase()) {
        if (set) throw new Error(`no equivalent for ${pattern}`)
        out += `[^${known}]`
      } else out += set ? known : `[${known}]`
    } else if (set) {
      if (char === ']') set = false
      out += char === '[' || char === '\\' ? `\\${char}` : char
    } else if (char === '[') {
      set = true
      out += '['
      if (pattern[i + 1] === '^') {
        out += '^'
        i++
      }
      if (pattern[i + 1] === ']') {
        out += '\\]'
        i++
      }
    } else if (char === '-') out += out === '' || out === '^' ? '-' : '*?'
    else if (char === '.') out += '[^]'
    else out += '{}|\\'.includes(char) ? `\\${char}` : char
  }
  new RegExp(out)
  return out
}

/** The top-level patterns of a query, each with what follows it, without comments. */
export function patterns(query) {
  const found = []
  let depth = 0
  let start = 0
  let text = ''
  for (let i = 0; i < query.length; i++) {
    const char = query[i]
    if (char === ';') {
      while (i < query.length && query[i] !== '\n') i++
      text += '\n'
      continue
    }
    if (depth === 0 && /[(["]/.test(char) && text.slice(start).trim()) {
      found.push(text.slice(start).trim())
      start = text.length
    }
    if (char === '"') {
      const from = i++
      while (query[i] !== '"') i += query[i] === '\\' ? 2 : 1
      text += query.slice(from, i + 1)
      continue
    }
    if ('(['.includes(char)) depth++
    if (')]'.includes(char)) depth--
    text += char
  }
  if (text.slice(start).trim()) found.push(text.slice(start).trim())
  return found
}

/** A query as OpenTUI can run it. Exported for scripts/treeSitterGrammarsSmoke.ts. */
export function translateQuery(query) {
  return (
    patterns(query)
      .filter((pattern) => !UNSUPPORTED.test(pattern) && (!/@conceal\b/.test(pattern) || /@(?!conceal|_)\w/.test(pattern)))
      .map((pattern) =>
        pattern
          .replace(
            /#(not-)?(any-)?lua-match\?(\s+@[\w.-]+\s+)"((?:[^"\\]|\\.)*)"/g,
            (_, not = '', any = '', capture, lua) => `#${any}${not}match?${capture}${JSON.stringify(luaPattern(JSON.parse(`"${lua}"`)))}`,
          )
          // Set on one capture, or read by Neovim alone.
          .replace(/\(#set!\s+@[^()]*\)/g, '')
          .replace(/\(#set!\s+(?:priority|conceal\w*|url|bo\.\w+)\b(?:"(?:[^"\\]|\\.)*"|[^()"])*\)/g, '')
          .replace(/\(#(?:not-has-ancestor|not-has-parent|offset|gsub|trim)[?!](?:"(?:[^"\\]|\\.)*"|[^()"])*\)/g, '')
          .replace(/\s*@conceal\b/g, '')
          .replace(/\s*@(?:no)?spell\b/g, '')
          // The app has one style for headings.
          .replace(/@markup\.heading\.\d\b/g, '@markup.heading')
          .replace(/[ \t]+$/gm, '')
          .replace(/\n{2,}/g, '\n'),
      )
      .filter((pattern) => pattern.includes('@'))
      .join('\n\n') + '\n'
  )
}

/** A query with the ones it says it builds on, first. */
function withInherited(root, name, seen = new Set()) {
  if (seen.has(name)) return ''
  seen.add(name)
  const query = readFileSync(path.join(root, 'runtime/queries', name, 'highlights.scm'), 'utf8')
  const parents =
    query
      .match(/^;+\s*inherits:\s*(.+)$/m)?.[1]
      .split(',')
      .map((parent) => parent.trim().replace(/[()]/g, '')) ?? []
  return parents.map((parent) => withInherited(root, parent, seen)).join('\n') + '\n' + query
}

async function build(name, catalog, nvim, work) {
  const theirs = THEIR_NAME[name] ?? name
  const source = catalog[theirs]
  if (!source) return
  const dir = path.join(work, name)
  await checkout(source.url, source.revision, dir)
  const grammar = path.join(dir, source.location ?? '')
  if (!existsSync(path.join(grammar, 'src/parser.c'))) {
    if (!existsSync(path.join(grammar, 'src/grammar.json'))) throw new Error('has neither parser.c nor grammar.json')
    await run(TOOL, ['generate', 'src/grammar.json'], grammar)
  }
  const wasm = path.join(work, `${name}.wasm`)
  await run(TOOL, ['build', '--wasm', grammar, '-o', wasm], work)
  const target = path.join(ASSETS, name)
  const own = OWN_QUERY.has(name)
  const query = own ? readFileSync(path.join(target, 'highlights.scm'), 'utf8') : translateQuery(withInherited(nvim, theirs))
  new Query(await Language.load(await readFile(wasm)), query)
  mkdirSync(target, { recursive: true })
  await copyFile(wasm, path.join(target, `tree-sitter-${name}.wasm`))
  if (!own) writeFileSync(path.join(target, 'highlights.scm'), `; From ${NVIM} (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs\n\n${query}`)
  rmSync(dir, { recursive: true, force: true })
  return { url: source.url, revision: source.revision }
}

async function main() {
  const file = path.join(ASSETS, 'sources.json')
  const sources = JSON.parse(readFileSync(file, 'utf8'))
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(sources.grammars)
  const work = mkdtempSync(path.join(tmpdir(), 'brumby-grammars-'))
  try {
    const nvim = path.join(work, 'nvim-treesitter')
    await checkout(NVIM, 'HEAD', nvim)
    const catalog = parseCatalog(readFileSync(path.join(nvim, 'lua/nvim-treesitter/parsers.lua'), 'utf8'))
    await Parser.init()
    const failed = []
    const queue = [...names]
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let name = queue.shift(); name; name = queue.shift()) {
          try {
            const source = await build(name, catalog, nvim, work)
            if (!source) {
              console.log(`${name}: not in nvim-treesitter, left as it is`)
              continue
            }
            sources.grammars[name] = source
            console.log(name)
          } catch (error) {
            failed.push(name)
            console.error(`${name}: ${error.message}`)
          }
        }
      }),
    )
    sources.queries = { url: NVIM, revision: await run('git', ['rev-parse', 'HEAD'], nvim) }
    sources.grammars = Object.fromEntries(Object.entries(sources.grammars).sort(([a], [b]) => a.localeCompare(b)))
    writeFileSync(file, `${JSON.stringify(sources, null, 2)}\n`)
    if (failed.length) {
      console.error(`Left as they were: ${failed.join(', ')}`)
      process.exitCode = 1
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
