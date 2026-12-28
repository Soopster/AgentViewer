; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(package) @variable

(extras
  (package) @variable.parameter)

(path) @string.special.path

(url) @string.special.url

(version_cmp) @operator

(version) @number

(marker_var) @attribute

(marker_op) @keyword.operator

(option) @function

"=" @operator

[
  "["
  "]"
  "("
  ")"
] @punctuation.bracket

[
  ","
  ";"
  "@"
] @punctuation.delimiter

[
  "${"
  "}"
] @punctuation.special

(env_var) @constant

(quoted_string) @string

(linebreak) @character.special

(comment) @comment
