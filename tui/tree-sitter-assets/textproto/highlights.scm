; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(string) @string

(field_name) @variable.member

(comment) @comment

(number) @number

"-" @operator

[
  ":"
  ";"
  ","
  "."
  "/"
] @punctuation.delimiter

(string_escape) @string.escape

(scalar_value
  [
    (identifier)
    (signed_identifier)
  ]) @number

[
  (open_squiggly)
  (close_squiggly)
  (open_square)
  (close_square)
  (open_arrow)
  (close_arrow)
] @punctuation.bracket
