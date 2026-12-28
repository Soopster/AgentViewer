; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(identifier) @variable

(dotted_identifier_list) @string

(function_expression_body
  (identifier) @function.call)

(((identifier) @function.call
  (#match? @function.call "^_?[a-z]"))
  .
  (selector
    .
    (argument_part))) @function.call

(annotation
  "@" @attribute
  name: (identifier) @attribute)

(template_substitution
  "$" @punctuation.special
  "{" @punctuation.special
  "}" @punctuation.special)

(template_substitution
  "$" @punctuation.special
  (identifier_dollar_escaped) @variable)

(escape_sequence) @string.escape

[
  ".."
  "??"
  "=="
  "!"
  "?"
  "&&"
  "%"
  "<"
  ">"
  "="
  ">="
  "<="
  "||"
  ">>>="
  ">>="
  "<<="
  "&="
  "|="
  "??="
  "%="
  "+="
  "-="
  "*="
  "/="
  "^="
  "~/="
  (shift_operator)
  (multiplicative_operator)
  (increment_operator)
  (is_operator)
  (prefix_operator)
  (equality_operator)
  (additive_operator)
] @operator

[
  "("
  ")"
  "["
  "]"
  "{"
  "}"
] @punctuation.bracket

[
  ";"
  "."
  ","
  ":"
  "?."
  "?"
  "=>"
] @punctuation.delimiter

(class_definition
  name: (identifier) @type)

(constructor_signature
  name: (identifier) @type)

(scoped_identifier
  scope: (identifier) @type)

(function_signature
  name: (identifier) @function.method)

(getter_signature
  (identifier) @function.method)

(setter_signature
  name: (identifier) @function.method)

(enum_declaration
  name: (identifier) @type)

(enum_constant
  name: (identifier) @type)

(void_type) @type

((scoped_identifier
  scope: (identifier) @type
  name: (identifier) @type)
  (#match? @type "^[A-Za-z]"))

(type_identifier) @type

(type_alias
  (type_identifier) @type.definition)

(type_arguments
  [
    "<"
    ">"
  ] @punctuation.bracket)

(inferred_type) @keyword

((identifier) @type
  (#match? @type "^_?[A-Z][^]*[a-z]"))

"Function" @type

(unconditional_assignable_selector
  (identifier) @property)

(conditional_assignable_selector
  (identifier) @property)

(this) @variable.builtin

(formal_parameter
  (identifier) @variable.parameter)

(named_argument
  (label
    (identifier) @variable.parameter))

[
  (hex_integer_literal)
  (decimal_integer_literal)
] @number

(decimal_floating_point_literal) @number.float

(symbol_literal) @string.special.symbol

(string_literal) @string

(true) @boolean

(false) @boolean

(null_literal) @constant.builtin

(comment) @comment

(documentation_comment) @comment.documentation

[
  "import"
  "library"
  "export"
  "as"
  "show"
  "hide"
] @keyword.import

[
  (case_builtin)
  "late"
  "on"
  "extends"
  "in"
  "super"
  "with"
] @keyword

[
  "is"
  "new"
] @keyword.operator

[
  "class"
  "enum"
  "extension"
  "interface"
  "typedef"
] @keyword.type

"return" @keyword.return

[
  "deferred"
  "factory"
  "get"
  "implements"
  "library"
  "operator"
  "mixin"
  "part"
  "set"
] @keyword

[
  "async"
  "async*"
  "sync*"
  "await"
  "yield"
] @keyword.coroutine

[
  (const_builtin)
  (final_builtin)
  "abstract"
  "covariant"
  "external"
  "static"
  "final"
  "base"
  "sealed"
  "required"
] @keyword.modifier

((identifier) @variable.builtin
  (#any-of? @variable.builtin
    "abstract" "as" "covariant" "deferred" "dynamic" "export" "external" "factory" "Function" "get"
    "implements" "import" "interface" "library" "operator" "mixin" "part" "set" "static" "typedef"))

[
  "if"
  "else"
  "switch"
  "default"
] @keyword.conditional

(conditional_expression
  [
    "?"
    ":"
  ] @keyword.conditional.ternary)

[
  "try"
  "throw"
  "catch"
  "finally"
] @keyword.exception

[
  "do"
  "while"
  "continue"
  "for"
  (break_statement)
] @keyword.repeat
