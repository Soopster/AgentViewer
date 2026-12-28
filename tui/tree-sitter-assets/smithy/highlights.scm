; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(control_key) @keyword.directive

(namespace) @module

"use" @keyword.import

(primitive) @type.builtin

[
  "enum"
  "intEnum"
  "list"
  "map"
  "set"
  "structure"
  "union"
  "namespace"
  "service"
  "operation"
  "resource"
] @keyword.type

(key_identifier) @variable.member

(shape_member
  (field) @variable.member)

(operation_field) @variable.member

(operation_error_field) @variable.member

(enum_member
  (enum_field) @constant)

(identifier) @type

(structure_resource
  (shape_id) @type)

(mixins
  (shape_id) @attribute)

(trait_statement
  (shape_id
    ) @attribute)

[
  "@"
  "-"
  "="
  ":="
] @operator

[
  "metadata"
  "apply"
  "for"
  "with"
] @keyword

(string) @string

(escape_sequence) @string.escape

(number) @number

(float) @number.float

(boolean) @boolean

(null) @constant.builtin

[
  "$"
  "#"
] @punctuation.special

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
  ":"
  "."
] @punctuation.delimiter

(comment) @comment

(documentation_comment) @comment.documentation
