; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

"use" @keyword.import

[
  "primitive"
  "embed"
  "let"
  "var"
  (compile_intrinsic)
  "as"
  "consume"
  "recover"
  "object"
  "where"
] @keyword

[
  "class"
  "struct"
  "type"
  "interface"
  "trait"
  "actor"
] @keyword.type

"fun" @keyword.function

"be" @keyword.coroutine

[
  "in"
  "is"
] @keyword.operator

"return" @keyword.return

[
  "iso"
  "trn"
  "ref"
  "val"
  "box"
  "tag"
  "#read"
  "#send"
  "#share"
  "#alias"
  "#any"
] @keyword.modifier

[
  "if"
  "ifdef"
  "iftype"
  "then"
  "else"
  "elseif"
  "match"
] @keyword.conditional

(if_statement
  "end" @keyword.conditional)

(iftype_statement
  "end" @keyword.conditional)

(match_statement
  "end" @keyword.conditional)

[
  "repeat"
  "until"
  "while"
  "for"
  "continue"
  "do"
  "break"
] @keyword.repeat

(do_block
  "end" @keyword.repeat)

(repeat_statement
  "end" @keyword.repeat)

[
  "try"
  (error)
  "compile_error"
] @keyword.exception

(try_statement
  "end" @keyword.exception)

(recover_statement
  "end" @keyword.exception)

(annotation) @attribute

(identifier) @variable

(this) @variable.builtin

(field
  name: (identifier) @variable.member)

(member_expression
  "."
  (identifier) @variable.member)

(constructor
  "new" @keyword.operator
  (identifier) @constructor)

(method
  (identifier) @function.method)

(behavior
  (identifier) @function.method)

(ffi_method
  (identifier) @function.method)

((ffi_method
  (string) @string.special)
  )

(call_expression
  callee: [
    (identifier) @function.method.call
    (ffi_identifier
      (identifier) @function.method.call)
    (member_expression
      "."
      (identifier) @function.method.call)
  ])

(parameter
  name: (identifier) @variable.parameter)

(lambda_parameter
  name: (identifier) @variable.parameter)

(type_alias
  (identifier) @type.definition)

(base_type
  name: (identifier) @type)

(generic_parameter
  (identifier) @type)

(lambda_type
  (identifier)? @function.method)

((identifier) @type
  (#match? @type "^_*[A-Z][a-zA-Z0-9_]*$"))

(unary_expression
  operator: [
    "not"
    "addressof"
    "digestof"
  ] @keyword.operator)

(binary_expression
  operator: [
    "and"
    "or"
    "xor"
    "is"
    "isnt"
  ] @keyword.operator)

[
  "="
  "?"
  "|"
  "&"
  "-~"
  "+"
  "-"
  "*"
  "/"
  "%"
  "%%"
  "<<"
  ">>"
  "=="
  "!="
  ">"
  ">="
  "<="
  "<"
  "+~"
  "*~"
  "/~"
  "%~"
  "%%~"
  "<<~"
  ">>~"
  "==~"
  "!=~"
  ">~"
  ">=~"
  "<=~"
  "<~"
  "+?"
  "-?"
  "*?"
  "/?"
  "%?"
  "%%?"
  "<:"
  "->"
] @operator

(string) @string

(source_file
  (string) @string.documentation)

(actor_definition
  (string) @string.documentation)

(class_definition
  (string) @string.documentation)

(primitive_definition
  (string) @string.documentation)

(interface_definition
  (string) @string.documentation)

(trait_definition
  (string) @string.documentation)

(struct_definition
  (string) @string.documentation)

(type_alias
  (string) @string.documentation)

(field
  (string) @string.documentation)

(constructor
  [
    (string) @string.documentation
    (block
      .
      (string) @string.documentation)
  ])

(method
  [
    (string) @string.documentation
    (block
      .
      (string) @string.documentation)
  ])

(behavior
  [
    (string) @string.documentation
    (block
      .
      (string) @string.documentation)
  ])

(character) @character

(escape_sequence) @string.escape

(number) @number

(float) @number.float

(boolean) @boolean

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
  "."
  ","
  ";"
  ":"
  "~"
  ".>"
  "=>"
] @punctuation.delimiter

[
  "@"
  "!"
  "^"
  "..."
] @punctuation.special

[
  (line_comment)
  (block_comment)
] @comment
