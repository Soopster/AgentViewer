; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(identifier) @variable

"include" @keyword.import

(include_statement
  (identifier) @type)

(include_statement
  (class_identifier
    (identifier) @type .))

[
  "inherits"
  "node"
  "tag"
  "require"
] @keyword

[
  "type"
  "class"
] @keyword.type

[
  "define"
  "function"
] @keyword.function

[
  "if"
  "elsif"
  "else"
  "unless"
  "case"
] @keyword.conditional

(default_case
  "default" @keyword.conditional)

(attribute
  name: (identifier) @attribute)

(attribute
  name: (variable
    (identifier) @attribute))

(lambda
  (variable
    (identifier) @variable.parameter))

(parameter
  (variable
    (identifier) @variable.parameter))

(function_call
  (identifier) @variable.parameter)

(iterator_statement
  (variable) @variable.parameter)

(function_declaration
  "function"
  .
  (identifier) @function)

(function_call
  (identifier) @function.call
  "(")

(defined_resource_type
  "define"
  .
  (identifier) @function)

(function_declaration
  "function"
  .
  (class_identifier
    (identifier) @function.method .))

(function_call
  (class_identifier
    (identifier) @function.method.call .))

(defined_resource_type
  "define"
  .
  (class_identifier
    (identifier) @function.method .))

(function_call
  (field_expression
    "."
    (identifier) @function.method.call)
  "(")

(type) @type

(builtin_type) @type.builtin

(class_definition
  (identifier) @type)

(class_definition
  (class_identifier
    (identifier) @type .))

(class_inherits
  (identifier) @type)

(class_inherits
  (class_identifier
    (identifier) @type .))

(resource_declaration
  (identifier) @type)

(resource_declaration
  (class_identifier
    (identifier) @type .))

(node_definition
  (node_name
    (identifier) @type))

((identifier) @type
  (#match? @type "^[A-Z]"))

((identifier) @type.builtin
  (#any-of? @type.builtin
    "Boolean" "Integer" "Float" "String" "Array" "Hash" "Regexp" "Variant" "Data" "Undef" "Default"
    "File"))

(class_identifier
  .
  (identifier) @module)

[
  "or"
  "and"
  "in"
] @keyword.operator

[
  "="
  "+="
  "->"
  "~>"
  "<<|"
  "<|"
  "|>"
  "|>>"
  "?"
  ">"
  ">="
  "<="
  "<"
  "=="
  "!="
  "<<"
  ">>"
  "+"
  "-"
  "*"
  "/"
  "%"
  "=~"
  "!~"
] @operator

[
  "|"
  "."
  ","
  ";"
  ":"
  "::"
  "=>"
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

(interpolation
  [
    "${"
    "}"
  ] @punctuation.special)

[
  "$"
  "@"
  "@@"
] @punctuation.special

(number) @number

(float) @number.float

(string) @string

(escape_sequence) @string.escape

(regex) @string.regexp

(boolean) @boolean

[
  (undef)
  (default)
] @variable.builtin

(comment) @comment
