; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

((atom) @constant
  )

(var) @variable

(char) @character

(integer) @number

(float) @number.float

(comment) @comment

((comment) @comment.documentation
  (#match? @comment.documentation "^[\\%][\\%]"))

"div" @keyword.operator

"fun" @keyword.function

[
  "("
  ")"
  "{"
  "}"
  "["
  "]"
  "#"
] @punctuation.bracket

[
  "=="
  "=:="
  "=/="
  "=<"
  ">="
  "<"
  ">"
] @operator

[
  ":"
  ":="
  "!"
  "+"
  "="
  "|"
  "?="
] @operator

[
  ","
  "."
  ";"
  "->"
  "=>"
] @punctuation.delimiter

[
  "receive"
  "if"
  "case"
  "of"
  "when"
  "after"
  "begin"
  "end"
  "maybe"
  "else"
] @keyword.conditional

[
  "catch"
  "try"
] @keyword.exception

((atom) @boolean
  (#any-of? @boolean "true" "false"))

((macro_call_expr) @constant.macro
  )

(pp_define
  lhs: _ @constant.macro
  )

((_preprocessor_directive) @keyword.directive
  )

(pp_include) @keyword.import

(pp_include_lib) @keyword.import

[
  (export_attribute)
  (export_record_attribute)
  (import_record_attribute)
] @keyword.import

(export_type_attribute) @type.definition

(export_type_attribute
  types: (fa
    fun: _ @type
    ))

(behaviour_attribute) @keyword.import

(module_attribute
  (atom) @module) @keyword.import

(wild_attribute
  name: (attr_name
    name: _ @attribute)) @attribute

[
  (record_expr)
  (qualified_record_expr)
  (anon_record_expr)
] @type

[
  (qualified_record_field_expr)
  (anon_record_field_expr)
] @type

(qualified_record_name
  module: _ @module
  name: _ @type) @type

(record_field_expr
  _ @variable.member) @type

(record_field_name
  _ @variable.member) @type

(record_name
  "#" @type
  name: _ @type) @type

(record_decl
  name: _ @type) @type.definition

(record_field
  name: _ @variable.member)

(record_field
  name: _ @variable.member
  ty: _ @type)

(type_alias
  name: _ @type) @type.definition

(spec) @type.definition

[
  (string)
  (binary)
] @string

(call
  expr: [
    (atom)
    (remote)
    (var)
  ] @function)

(call
  (atom) @keyword.exception
  (#any-of? @keyword.exception "error" "throw" "exit"))

(call
  expr: (paren_expr
    "(" @function.call
    ")" @function.call))

(external_fun) @function.call

(internal_fun
  fun: (atom) @function.call)

(function_clause
  name: (atom) @function)

(fa
  fun: (atom) @function)
