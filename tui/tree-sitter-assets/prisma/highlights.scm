; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(variable) @variable

[
  "datasource"
  "generator"
  "model"
  "view"
] @keyword

[
  "type"
  "enum"
] @keyword.type

(comment) @comment

(developer_comment) @comment.documentation

[
  (attribute)
  (call_expression)
] @function

(arguments) @property

(column_type) @type

(enumeral) @constant

(column_declaration
  (identifier) @variable)

(string) @string

[
  "("
  ")"
  "["
  "]"
  "{"
  "}"
] @punctuation.bracket

[
  "="
  "@"
] @operator
