// Every language of the terminal app gets colour, through OpenTUI's own worker. A grammar whose query names
// a node it does not have loads without a word and colours nothing: eight languages once shipped that way.
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getTreeSitterClient } from '@opentui/core'
import { CODE_LANGUAGES, detectCodeFiletypeFromPath } from '../lib/codeLanguages'
import { registerExtraTreeSitterParsers } from '../tui/opentui/treeSitterParsers'
import { luaPattern, patterns, translateQuery } from './updateTreeSitterGrammars.mjs'

const SAMPLES: Record<string, string> = {
  ada: 'procedure A is\n  X : Integer := 1; -- c\nbegin\n  null;\nend A;',
  asm: 'main:\n  mov eax, 1 ; c\n  ret',
  astro: '---\nconst a = "x"\n---\n<p class="b">{a}</p>\n<script>let b = 1</script>',
  awk: 'BEGIN { x = 1; print "a" } # c',
  bash: 'if [ -f a ]; then echo "$HOME"; fi # c',
  bicep: "param a string = 'x'\nresource b 'c@2020' = { name: a }",
  c: '#include <a.h>\nint main(void) { return 1; } // c',
  clojure: '(defn f [x] (+ x 1)) ; c\n(def a "s")',
  cmake: 'set(A "x") # c\nif(A)\n  message("a")\nendif()',
  commonlisp: '(defun f (x) (+ x 1)) ; c\n"s"',
  cpp: 'class A { public: int b = 1; }; // c\nnamespace x { template <typename T> T f(); }',
  csharp: 'using System; class A { int B() { return 1; } } // c',
  css: '.a { color: #fff; width: 1px; } /* c */',
  csv: 'a,1,true\nb,2,false',
  cue: 'package a\n#B: { c: string, d: 1 } // c',
  d: 'import std.stdio; void main() { int a = 1; writeln("x"); } // c',
  dart: 'class A { final int b = 1; String c() => "x"; } // c',
  diff: '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n',
  dockerfile: 'FROM node:22 AS a\nRUN echo "x" && ls\n# c\nENV A=1\n',
  dot: 'digraph G { a -> b [label="x"]; } // c',
  dtd: '<!ELEMENT a (b, c)>\n<!ATTLIST a d CDATA #REQUIRED>',
  editorconfig: 'root = true\n[*]\nindent_size = 2\n',
  eex: '<p><%= if a do %>x<% end %></p>',
  elisp: '(defun f (x) "doc" (+ x 1)) ; c',
  elixir: 'defmodule A do\n  def f(x), do: x + 1 # c\nend',
  elm: 'module A exposing (..)\n\nf : Int -> Int\nf x =\n    x + 1\n',
  embedded_template: '<p><%= a %></p><%# c %>',
  erlang: '-module(a).\nf(X) -> X + 1. % c\n',
  fennel: '(fn f [x] (+ x 1)) ; c',
  fish: 'function f\n  echo "x" # c\nend',
  fsharp: 'module A\nlet f x = x + 1 // c\nlet s = "a"\n',
  gdscript: 'extends Node\nfunc f(x):\n\treturn 1 # c\n',
  git_config: '[user]\n  name = x # c\n',
  git_rebase: 'pick abc1234 Message\nsquash def5678 Other\n',
  gitattributes: '*.png binary\n* text=auto # c\n',
  gitignore: '# c\nnode_modules/\n!*.log\n',
  gleam: 'import a\npub fn f(x: Int) -> Int { x + 1 } // c',
  glimmer: '<div class="a">{{#if b}}{{c}}{{/if}}</div>',
  glsl: 'uniform vec3 a; void main() { float b = 1.0; } // c',
  go: 'package a\nfunc f(x int) string { return "x" } // c',
  gomod: 'module a.com/b\n\ngo 1.22\n\nrequire c.com/d v1.0.0\n',
  gosum: 'a.com/b v1.0.0 h1:abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ=\n',
  gotmpl: '{{ if .A }}{{ .B | printf "x" }}{{ end }}{{/* c */}}',
  graphql: 'type A { b: String! } # c\nquery Q { a(id: 1) { b } }',
  groovy: 'def f(x) { return "a" } // c',
  haskell: 'module A where\nf :: Int -> Int\nf x = x + 1 -- c\n',
  hcl: 'resource "a" "b" {\n  c = 1 # d\n}\n',
  heex: '<div class={@a}><%= if @b do %>x<% end %></div>',
  hjson: '{\n  # c\n  a: 1\n  "b": true\n}',
  html: '<p class="a">x</p><!-- c --><script>const b = "y"</script>',
  http: 'GET https://a.com/b HTTP/1.1\nAccept: application/json\n\n',
  hurl: 'GET https://a.com\nHTTP 200\n[Asserts]\nstatus == 200\n',
  ini: '[a]\nb = 1\n; c\n',
  java: 'class A { private int b = 1; String c() { return "x"; } } // c',
  javascript: 'const a = (b) => `x${b}` // c\nclass C {}',
  jinja: '{% if a %}{{ b | upper }}{% endif %}{# c #}',
  jq: 'def f(x): x + 1; .a | map(select(.b == "c")) # d',
  json: '{"a": [1, true, null, "b"]}',
  json5: "{a: 1, 'b': true} // c",
  jsonnet: 'local a = 1; { b: a, c: "d" } // e',
  julia: 'function f(x)\n  return "a" # c\nend',
  just: 'a := "x"\n# c\nbuild b:\n  echo {{a}}\n',
  kdl: 'node "a" b=1 { child true } // c',
  kotlin: 'package a\nclass A(val b: Int) { fun c(): String? { return null } } // d',
  latex: '\\documentclass{a}\n\\begin{document}\n\\section{B} % c\n\\end{document}',
  liquid: '{% if a %}{{ b | upcase }}{% endif %}',
  lua: 'local function f(a) if a then return nil end end -- c\nprint("x")',
  luau: 'local a: number = 1 -- c\nfunction f(x: string): string return x end',
  make: 'A := 1\nall: b # c\n\techo "$(A)"\n',
  markdown: '# Title\n\n**a** `b`\n\n```ts\nconst c = 1\n```\n',
  markdown_inline: '**a** `b` [c](d)',
  matlab: 'function y = f(x)\n  y = x + 1; % c\nend',
  mermaid: 'sequenceDiagram\n  A->>B: hello\n',
  meson: "project('a', 'c')\nb = true # c\n",
  nasm: 'section .text\nmain:\n  mov eax, 1 ; c\n',
  nginx: 'server {\n  listen 80; # c\n  location / { return 200; }\n}\n',
  nickel: 'let a = 1 in { b = a, c = "d" } # e',
  ninja: 'rule cc\n  command = gcc $in\nbuild a.o: cc a.c\n',
  nix: '{ pkgs, ... }: let a = 1; in { b = "c"; } # d',
  nu: 'def f [x: int] { echo "a" } # c',
  objc: '#import <A/A.h>\n@interface B : NSObject\n- (void)c;\n@end',
  ocaml: 'let f x = x + 1 (* c *)\nmodule A = struct type t = int end',
  odin: 'package a\nmain :: proc() { b := 1 } // c',
  pascal: 'program A;\nvar b: Integer;\nbegin\n  b := 1; // c\nend.',
  perl: 'use strict;\nsub f { my $a = "x"; return $a; } # c',
  php: '<p>x</p><?php function f($a) { return "b"; } // c\n?>',
  pkl: 'module a\nb: Int = 1 // c\nc = "d"\n',
  po: 'msgid "a"\nmsgstr "b"\n',
  pony: 'actor Main\n  new create(env: Env) =>\n    env.out.print("a") // c\n',
  powershell: 'function Get-A { param([string]$a) if ($a) { Write-Host "x" } } # c',
  prisma: 'model A {\n  id Int @id // c\n  b String?\n}\n',
  promql: 'sum(rate(a_total{b="c"}[5m])) by (d)',
  properties: '# c\na.b=1\n',
  proto: 'syntax = "proto3";\nmessage A { string b = 1; } // c',
  pug: 'div.a\n  p(class="b") x\n',
  puppet: "class a {\n  file { '/b': ensure => present } # c\n}",
  purescript: 'module A where\nf :: Int -> Int\nf x = x + 1 -- c\n',
  python: 'def f(x: int) -> str:\n    return "a" # c\nclass B: pass',
  ql: 'import cpp\nfrom Function f where f.getName() = "a" select f',
  r: 'f <- function(x) { x + 1 } # c\na <- "b"',
  racket: '#lang racket\n(define (f x) (+ x 1)) ; c',
  re2c: '/*!re2c\n  a = [0-9]+;\n  a { return 1; }\n*/',
  regex: '^[a-z]+(b|c)?\\d{2}$',
  rego: 'package a\nallow = true { input.b == "c" } # d',
  requirements: 'a==1.0 # c\nb>=2\n',
  rescript: 'let f = (x) => x + 1 // c\ntype a = {b: string}',
  robot: '*** Test Cases ***\nA Test\n    Log    x\n',
  roc: 'f = \\x -> x + 1 # c\n',
  ron: 'A(b: 1, c: "d", e: true) // f',
  rst: 'Title\n=====\n\n.. note:: x\n\n**a** ``b``\n',
  ruby: 'class A\n  def f(x) = "a#{x}" # c\nend',
  rust: 'fn main() { let a: u32 = 1; println!("x"); } // c',
  scala: 'object A { def f(x: Int): String = "a" } // c',
  scheme: '(define (f x) (+ x 1)) ; c',
  scss: '$a: 1px;\n.b { &:hover { width: $a; } } // c',
  slint: 'component A { width: 1px; Text { text: "b"; } } // c',
  smithy: 'namespace a.b\nstructure C { d: String } // e\n',
  solidity: 'pragma solidity ^0.8.0;\ncontract A { uint256 public a = 1; } // c',
  sparql: 'SELECT ?a WHERE { ?a <http://b> "c" } # d',
  sql: "SELECT a, count(*) FROM b WHERE c = 'd' -- e\nORDER BY a;",
  ssh_config: 'Host a\n  User b\n  Port 22 # c\n',
  starlark: 'load("a", "b")\ndef f(x):\n    return 1 # c',
  svelte: '<script>let a = 1</script>\n{#if a}<p class="b">{a}</p>{/if}',
  swift: 'import A\nstruct B { let c: Int = 1; func d() -> String { "x" } } // e',
  tcl: 'proc f {x} { puts "a" } ;# c\nset b 1\n',
  teal: 'local a: number = 1 -- c\nlocal function f(x: string): string return x end',
  templ: 'package a\n\ntempl B(c string) {\n\t<p class="d">{ c }</p>\n}\n',
  terraform: 'variable "a" {\n  type = string # c\n}\n',
  textproto: 'a: 1 # c\nb { c: "d" }\n',
  thrift: 'namespace go a\nstruct B { 1: string c } // d',
  tlaplus: '---- MODULE A ----\nEXTENDS Naturals\nB == 1 + 2 \\* c\n====',
  toml: '[a]\nb = 1 # c\nd = "e"\n',
  tsv: 'a\t1\nb\t2\n',
  turtle: '@prefix a: <http://b> .\na:c a:d "e" . # f\n',
  twig: '{% if a %}{{ b|upper }}{% endif %}{# c #}',
  typescript: 'interface A { b: string }\nconst c = (d: number): A => ({ b: `x${d}` }) // e',
  typescriptreact: 'const A = ({ b }: { b: string }) => <p className="c">{b}</p>',
  typespec: 'import "@a/b";\nmodel C { d: string; } // e',
  typst: '= Title\n#let a = 1 // c\n*b*',
  v: 'module main\nfn main() { a := 1 println("x") } // c',
  vala: 'class A : Object { public int b = 1; } // c',
  vhdl: 'entity a is\n  port (b : in std_logic); -- c\nend a;',
  vim: 'function! F()\n  let a = "b"\n  echo a\nendfunction\n" c\n',
  vue: '<template><p :class="a">{{ b }}</p></template>\n<script lang="ts">\nconst b: number = 1\n</script>\n',
  wgsl: '@vertex fn main() -> vec4<f32> { let a = 1.0; return vec4<f32>(a); } // c',
  wit: 'package a:b;\ninterface c { d: func(e: string) -> u32; } // f',
  xml: '<?xml version="1.0"?>\n<a b="c">d<!-- e --></a>',
  yaml: '# c\na: 1\nb:\n  - "x"\n  - true\n',
  yuck: '(defwidget a [b] (box :class "c" b)) ; d',
  zig: 'const std = @import("std");\npub fn main() void { var a: u32 = 1; } // c',
}
/** Languages held inside another, with a group only the inner one gives. */
const EMBEDDED: Array<[string, string, RegExp]> = [
  ['astro', '---\nconst a = "x"\n---\n', /^keyword/],
  ['dockerfile', 'FROM a\nRUN if true; then ls; fi\n', /^keyword\.conditional/],
  ['html', '<script>const b = 1</script>', /^keyword/],
  ['heex', '<%= if @b do %>x<% end %>', /^keyword/],
  ['make', 'a:\n\tif true; then ls; fi\n', /^keyword\.conditional/],
  ['markdown', '```yml\na: 1\n```\n', /^property/],
  ['php', '<p>x</p><?php echo 1; ?>', /^tag/],
  ['svelte', '<script>const b = 1</script>', /^keyword/],
  ['vue', '<script>\nconst b = 1\n</script>\n', /^keyword/],
]

assert.equal(luaPattern('^%u[%w_]*$'), '^[A-Z][A-Za-z0-9_]*$')
assert.equal(luaPattern('^-?%.%S'), '^-?\\.[^\\s]')
assert.deepEqual(patterns('; (a) @b\n(c "(;") @d ; e\n"f" @g'), ['(c "(;") @d', '"f" @g'])
assert.equal(translateQuery('((a) @b (#has-ancestor? @b c))\n((a) @b @spell (#set! conceal "") (#set! @b url @b))').trim(), '((a) @b  )')

const folders = readdirSync(fileURLToPath(new URL('../tui/tree-sitter-assets', import.meta.url)), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
const languages = [...Object.keys(CODE_LANGUAGES), 'markdown_inline']
assert.deepEqual(folders.sort(), languages.sort(), 'the languages listed and the grammars shipped differ')
const words = Object.entries(CODE_LANGUAGES).flatMap(([name, others]) => [name, ...others.split(' ').filter(Boolean)])
assert.equal(new Set(words).size, words.length, 'two languages go by the same name')
assert.deepEqual(['a/Dockerfile.dev', 'b.kts', 'Makefile', '.env.local', 'c.jsx', 'README'].map(detectCodeFiletypeFromPath), [
  'dockerfile',
  'kotlin',
  'make',
  'bash',
  'javascriptreact',
  undefined,
])

registerExtraTreeSitterParsers()
const client = getTreeSitterClient()
await client.initialize()
const groups = async (language: string, text: string) => {
  const { highlights, warning, error } = await client.highlightOnce(text, language)
  if (warning || error) throw new Error(warning ?? error)
  return (highlights ?? []).map(([, , group]) => group).filter((group) => !group.startsWith('_'))
}
const failed: string[] = []
for (const language of languages) {
  try {
    const found = await groups(language, SAMPLES[language] ?? '')
    if (new Set(found).size < 2) failed.push(`${language}: ${found.length} coloured, as ${[...new Set(found)].join()}`)
  } catch (error) {
    failed.push(`${language}: ${error instanceof Error ? error.message : error}`)
  }
}
for (const [language, text, expected] of EMBEDDED) {
  if (!(await groups(language, text)).some((group) => expected.test(group))) failed.push(`${language}: the code inside it has no colour`)
}
assert.deepEqual(failed, [])
await client.destroy()
console.log(`tree-sitter grammars: PASS (${languages.length} languages)`)
process.exit(0)
