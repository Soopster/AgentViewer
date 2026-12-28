; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

[
  "msgctxt"
  "msgid"
  "msgid_plural"
  "msgstr"
  "msgstr_plural"
] @keyword

[
  "["
  "]"
] @punctuation.bracket

(string) @string

(escape_sequence) @string.escape

(number) @number

(comment) @comment

(comment
  (reference
    (text) @string.special.path))

(comment
  (flag
    (text) @keyword.directive))
