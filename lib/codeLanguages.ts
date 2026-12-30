// Which language a file or a code block is coloured as, in the browser, the terminal and the phone.
// Two colourers read it: Highlights (lib/codeHighlight.ts) first, and the terminal's tree-sitter for what
// Highlights has no lexer for. `tui/opentui/treeSitterParsers.ts` registers one
// parser for each language here, so a new language is one line, its folder in `tui/tree-sitter-assets`
// (scripts/updateTreeSitterGrammars.mjs) and a sample in scripts/treeSitterGrammarsSmoke.ts.

/** Each grammar with the file extensions and other names it goes by. */
export const CODE_LANGUAGES: Record<string, string> = {
  ada: 'adb ads',
  asm: 's',
  astro: '',
  awk: 'gawk',
  bash: 'sh shell shellscript zsh ksh env',
  bicep: 'bicepparam',
  c: 'h',
  clojure: 'clj cljs cljc edn',
  cmake: '',
  commonlisp: 'lisp lsp cl common-lisp',
  cpp: 'c++ cc cxx hpp hxx hh h++ cu cuda ino arduino',
  csharp: 'c# cs c_sharp csx',
  css: '',
  csv: '',
  cue: '',
  d: 'di',
  dart: '',
  diff: 'patch',
  dockerfile: 'docker containerfile',
  dot: 'gv graphviz',
  dtd: '',
  editorconfig: '',
  eex: '',
  elisp: 'el emacs-lisp emacs_lisp',
  elixir: 'ex exs',
  elm: '',
  embedded_template: 'ejs erb embeddedtemplate',
  erlang: 'erl hrl',
  fennel: 'fnl',
  fish: '',
  fsharp: 'f# fs fsi fsx fsscript',
  gdscript: 'gd',
  git_config: 'gitconfig',
  git_rebase: '',
  gitattributes: '',
  gitignore: 'dockerignore npmignore ignore',
  gleam: '',
  glimmer: 'hbs handlebars gjs gts',
  glsl: 'vert frag geom comp tesc tese',
  go: 'golang',
  gomod: '',
  gosum: '',
  gotmpl: 'tmpl gohtml',
  graphql: 'gql graphqls',
  groovy: 'gradle gvy',
  haskell: 'hs lhs',
  hcl: '',
  heex: 'leex',
  hjson: '',
  html: 'htm xhtml',
  http: 'rest',
  hurl: '',
  ini: 'cfg conf',
  java: '',
  javascript: 'js jsx javascriptreact mjs cjs',
  jinja: 'j2 jinja2',
  jq: '',
  json: 'jsonc',
  json5: '',
  jsonnet: 'libsonnet',
  julia: 'jl',
  just: '',
  kdl: '',
  kotlin: 'kt kts',
  latex: 'tex sty bib',
  liquid: '',
  lua: '',
  luau: '',
  make: 'mk makefile',
  markdown: 'md mdown mkd mdx',
  matlab: '',
  mermaid: 'mmd',
  meson: '',
  nasm: '',
  nginx: 'nginxconf',
  nickel: 'ncl',
  ninja: '',
  nix: '',
  nu: 'nushell',
  objc: 'm mm objective-c objective_c objectivec',
  ocaml: 'ml mli',
  odin: '',
  pascal: 'pas pp dpr delphi',
  perl: 'pl pm',
  php: 'phtml',
  pkl: '',
  po: 'pot',
  pony: '',
  powershell: 'ps1 psm1 psd1 pwsh',
  prisma: '',
  promql: '',
  properties: '',
  proto: 'protobuf',
  pug: 'jade',
  puppet: '',
  purescript: 'purs',
  python: 'py pyi pyw',
  ql: 'qll',
  r: '',
  racket: 'rkt',
  re2c: '',
  regex: '',
  rego: '',
  requirements: '',
  rescript: 'res resi',
  robot: '',
  roc: '',
  ron: '',
  rst: 'rest-text',
  ruby: 'rb rake gemspec ru',
  rust: 'rs',
  scala: 'sc sbt',
  scheme: 'scm ss',
  scss: 'sass less',
  slint: '',
  smithy: '',
  solidity: 'sol',
  sparql: 'rq',
  sql: 'ddl dml psql mysql sqlite',
  ssh_config: 'sshconfig',
  starlark: 'bzl bazel star',
  svelte: '',
  swift: '',
  tcl: '',
  teal: 'tl',
  templ: '',
  terraform: 'tf tfvars',
  textproto: 'textpb pbtxt',
  thrift: '',
  tlaplus: 'tla tla+',
  toml: '',
  tsv: '',
  turtle: 'ttl',
  twig: '',
  typescript: 'ts cts mts',
  typescriptreact: 'tsx ctsx mtsx',
  typespec: 'tsp',
  typst: 'typ',
  v: '',
  vala: 'vapi',
  vhdl: 'vhd',
  vim: 'viml vimscript',
  vue: '',
  wgsl: '',
  wit: '',
  xml: 'xsd xsl xslt svg plist csproj fsproj vbproj props targets',
  yaml: 'yml',
  yuck: '',
  zig: 'zon',
}

/** Files known by their whole name, in lower case. */
const FILETYPE_BY_BASENAME: Record<string, string> = {
  appfile: 'ruby',
  berksfile: 'ruby',
  brewfile: 'ruby',
  fastfile: 'ruby',
  gemfile: 'ruby',
  guardfile: 'ruby',
  podfile: 'ruby',
  rakefile: 'ruby',
  thorfile: 'ruby',
  vagrantfile: 'ruby',
  '.bash_aliases': 'bash',
  '.bash_logout': 'bash',
  '.bash_profile': 'bash',
  '.bashrc': 'bash',
  '.envrc': 'bash',
  '.kshrc': 'bash',
  '.profile': 'bash',
  '.zlogin': 'bash',
  '.zlogout': 'bash',
  '.zprofile': 'bash',
  '.zshenv': 'bash',
  '.zshrc': 'bash',
  tiltfile: 'starlark',
  'cargo.lock': 'toml',
  'poetry.lock': 'toml',
  'uv.lock': 'toml',
  pipfile: 'toml',
  'cmakelists.txt': 'cmake',
  containerfile: 'dockerfile',
  dockerfile: 'dockerfile',
  '.gitconfig': 'git_config',
  '.gitmodules': 'git_config',
  'git-rebase-todo': 'git_rebase',
  gnumakefile: 'make',
  makefile: 'make',
  'go.mod': 'gomod',
  'go.sum': 'gosum',
  'go.work': 'gomod',
  jenkinsfile: 'groovy',
  justfile: 'just',
  '.justfile': 'just',
  'meson.build': 'meson',
  'meson_options.txt': 'meson',
  'nginx.conf': 'nginx',
  'requirements.txt': 'requirements',
  ssh_config: 'ssh_config',
  sshd_config: 'ssh_config',
  '.npmrc': 'ini',
  '.babelrc': 'json',
  '.eslintrc': 'json',
  '.prettierrc': 'json',
  '.swcrc': 'json',
  'bun.lock': 'json',
  '.vimrc': 'vim',
  gvimrc: 'vim',
}

/** JSX is the JavaScript grammar under the name editors and language servers use. */
const REPORTED_AS: Record<string, string> = { jsx: 'javascriptreact', javascriptreact: 'javascriptreact' }

const FILETYPE_BY_WORD = new Map(
  Object.entries(CODE_LANGUAGES).flatMap(([filetype, words]) =>
    [filetype, ...words.split(' ').filter(Boolean)].map((word) => [word, REPORTED_AS[word] ?? filetype] as const),
  ),
)

export function normalizeCodeFiletype(language: string): string | undefined {
  return FILETYPE_BY_WORD.get(language.trim().replace(/^\./, '').toLowerCase())
}

function wordsOfPath(filePath: string): { known?: string; extension: string } {
  const slash = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'))
  const name = filePath.slice(slash + 1).toLowerCase()
  // `Dockerfile.dev` and `.env.local` go by what comes first.
  const known = FILETYPE_BY_BASENAME[name] ?? (/^(?:docker|container)file\./.test(name) ? 'dockerfile' : /^\.env\./.test(name) ? 'bash' : undefined)
  return { known, extension: name.slice(name.lastIndexOf('.') + 1) }
}

export function detectCodeFiletypeFromPath(filePath?: string): string | undefined {
  if (!filePath) return undefined
  const { known, extension } = wordsOfPath(filePath)
  return known ?? normalizeCodeFiletype(extension)
}

/** Highlights' own names for languages the table lists under another. */
const LEXER_BY_FILETYPE: Record<string, string> = {
  commonlisp: 'lisp',
  glimmer: 'hbs',
  javascriptreact: 'jsx',
  typescriptreact: 'tsx',
}
/** Words that share a grammar above but have a lexer of their own, so they must not be widened to it. */
const OWN_LEXER = new Set('edn gjs gts jsonc less mdx sass svg'.split(' '))

/** The language a file is shown as and coloured with, such as `tsx`, or undefined for one that is not code. */
export function codeLanguageFromPath(filePath?: string): string | undefined {
  if (!filePath) return undefined
  const { known, extension } = wordsOfPath(filePath)
  if (!known && OWN_LEXER.has(extension)) return extension
  const filetype = known ?? normalizeCodeFiletype(extension)
  return filetype && (LEXER_BY_FILETYPE[filetype] ?? filetype)
}

/** The name Highlights has for a language, or null when it has no lexer for it. */
export function highlightsLexer(language: string, supports: (name: string) => boolean): string | null {
  const name = language.trim().split(/\s+/)[0]?.replace(/^\./, '').toLowerCase() ?? ''
  if (!name) return null
  if (supports(name)) return name
  const filetype = normalizeCodeFiletype(name)
  // EJS holds JavaScript where the ERB lexer expects Ruby.
  if (!filetype || filetype === 'embedded_template') return null
  const lexer = LEXER_BY_FILETYPE[filetype] ?? filetype
  return supports(lexer) ? lexer : null
}
