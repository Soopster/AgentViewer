; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(method) @function.method

(header
  name: (_) @constant)

(header
  value: (_) @string)

(identifier) @variable

(variable_declaration
  "@" @character.special)

(variable_declaration
  (value) @string)

(comment
  "=" @operator)

(variable_declaration
  "=" @operator)

(comment
  "@" @keyword
  name: (_) @keyword)

(request
  url: (_) @string.special.url)

(http_version) @string.special

(status_code) @number

(status_text) @string

[
  "{{"
  "}}"
  "{%"
  "%}"
] @punctuation.special

">" @punctuation.special

(header
  ":" @punctuation.delimiter)

(external_body
  path: (_) @string.special.path)

[
  (comment)
  (request_separator)
] @comment
