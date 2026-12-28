; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(comment) @comment

(key) @property

(value) @string

(value
  (escape) @string.escape)

((value) @boolean
  (#any-of? @boolean "true" "false"))

((value) @number
  (#match? @number "^[0-9]+$"))

((index) @number
  (#match? @number "^[0-9]+$"))

((substitution
  (key) @constant)
  (#match? @constant "^_*[A-Z][A-Z0-9_]+$"))

(substitution
  (key) @function
  "::" @punctuation.special
  (secret) @constant.macro)

(property
  [
    "="
    ":"
  ] @operator)

[
  "${"
  "}"
] @punctuation.special

(substitution
  ":" @punctuation.special)

[
  "["
  "]"
] @punctuation.bracket

[
  "."
  "\\"
] @punctuation.delimiter
