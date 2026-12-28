; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(enum_variant) @constant

(struct_entry
  (identifier) @variable.member)

(struct_entry
  (enum_variant
    (identifier) @constant))

(struct_name
  (identifier)) @type

(unit_struct) @type.builtin

(string) @string

(boolean) @boolean

(integer) @number

(float) @number.float

(char) @character

[
  (line_comment)
  (block_comment)
] @comment

[
  "{"
  "}"
] @punctuation.bracket

[
  "("
  ")"
] @punctuation.bracket

[
  "["
  "]"
] @punctuation.bracket

[
  ","
  ":"
] @punctuation.delimiter

"-" @operator

(escape_sequence) @string.escape
