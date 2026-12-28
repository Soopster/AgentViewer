; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

[
  "package"
  "import"
] @keyword.import

(package_identifier) @module

(import_spec
  [
    "."
    "_"
  ] @punctuation.special)

[
  (attr_path)
  (package_path)
] @string.special.url

(attribute) @attribute

[
  "if"
  "else"
  "otherwise"
  "fallback"
] @keyword.conditional

"for" @keyword.repeat

(for_clause
  "_" @punctuation.special)

"let" @keyword

"try" @keyword.exception

"func" @keyword.function

"in" @keyword.operator

[
  "+"
  "-"
  "*"
  "/"
  "|"
  "&"
  "||"
  "&&"
  "=="
  "!="
  "<"
  "<="
  ">"
  ">="
  "=~"
  "!~"
  "!"
  "="
  "~"
] @operator

(identifier) @variable

(field
  (label
    (identifier) @variable.member))

(selector_expression
  (_)
  (identifier) @property)

(call_expression
  function: (identifier) @function.call)

(call_expression
  function: (selector_expression
    (_)
    (identifier) @function.call))

(call_expression
  function: (builtin_function) @function.call)

(builtin_function) @function.builtin

(parameter
  name: (identifier) @variable.parameter)

(labeled_argument
  label: (identifier) @variable.parameter)

(primitive_type) @type.builtin

((identifier) @type
  (#match? @type "^_?#"))

[
  (slice_type)
  (pointer_type)
] @type

[
  ","
  ":"
  "->"
] @punctuation.delimiter

[
  "{"
  "}"
] @punctuation.bracket

[
  "["
  "]"
] @punctuation.bracket

[
  "("
  ")"
] @punctuation.bracket

[
  (ellipsis)
  "?"
] @punctuation.special

(spread_expression
  "..." @punctuation.special)

(string) @string

[
  (escape_char)
  (escape_unicode)
] @string.escape

(number) @number

(float) @number.float

(si_unit
  (float)
  (_) @string.special.symbol)

(boolean) @boolean

[
  (null)
  (top)
  (bottom)
] @constant.builtin

(interpolation
  "\\(" @punctuation.special
  (_)
  ")" @punctuation.special)

(interpolation
  "\\("
  (identifier) @variable
  ")")

(comment) @comment
