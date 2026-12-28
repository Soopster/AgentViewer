; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

"#" @punctuation.special

[
  ":"
  ";"
  ","
] @punctuation.delimiter

[
  "("
  ")"
  "{"
  "}"
  "["
  "]"
] @punctuation.bracket

[
  "-"
  "+"
  "*"
  "/"
  "=="
  "!="
  "<"
  "<="
  ">"
  ">="
  "="
] @operator

[
  "in"
  "and"
  "or"
  "not"
] @keyword.operator

[
  "import"
  "include"
] @keyword.import

[
  "let"
  "set"
  "show"
] @keyword

[
  "for"
  "while"
  "break"
  "continue"
] @keyword.repeat

[
  "if"
  "else"
] @keyword.conditional

(for
  "in" @keyword.repeat)

(number) @number

(string) @string

(bool) @boolean

(ident) @constant

(tagged
  field: (ident) @variable.member)

(call
  item: (ident) @function.call)

(heading
  "=" @markup.heading) @markup.heading

(heading
  "==" @markup.heading) @markup.heading

(heading
  "===" @markup.heading) @markup.heading

(heading
  "====" @markup.heading) @markup.heading

(heading
  "=====" @markup.heading) @markup.heading

(heading
  "======" @markup.heading) @markup.heading

(strong) @markup.strong

(emph) @markup.italic

((url) @markup.link.url
  )

(call
  item: (ident) @_link
  (#eq? @_link "link")
  (group
    .
    (string) @markup.link.url
    ))

(raw_span) @markup.raw

(raw_blck) @markup.raw

(raw_blck
  lang: (ident) @label)

(raw_blck
  (blob) @markup.raw.block)

(label) @markup.link.label

(ref) @markup.link

(math) @markup.math

(comment) @comment
