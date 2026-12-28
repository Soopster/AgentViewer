; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(comment) @comment

[
  "forall"
  "in"
  "let"
  "default"
  "doc"
  "rec"
  "optional"
  "priority"
  "force"
  "not_exported"
] @keyword

"fun" @keyword.function

"import" @keyword.import

[
  "if"
  "then"
  "else"
] @keyword.conditional

"match" @keyword.conditional

(types) @type

[
  "Array"
  "Number"
  "Dyn"
  "Bool"
  "String"
] @type.builtin

(bool) @boolean

"null" @constant.builtin

(enum_tag) @constant

(num_literal) @number

[
  (infix_op)
  "|>"
  "="
  "&"
  "&&"
  "||"
  "=="
  "+"
  "-"
  "*"
  "/"
  "%"
  "!"
  "?"
  "!="
  "<"
  "<="
  ">"
  ">="
  "@"
  ".."
  "++"
] @operator

"or" @keyword.operator

(type_atom) @type

(static_string) @string

(chunk_literal_single) @string

(chunk_literal_multi) @string

(str_esc_char) @string.escape

[
  "{"
  "}"
  "("
  ")"
  "[|"
  "|]"
  "["
  "]"
] @punctuation.bracket

[
  ","
  "."
  ":"
  ";"
  "|"
  "->"
  "=>"
] @punctuation.delimiter

(multstr_start) @string

(multstr_end) @string

[
  (interpolation_start)
  (interpolation_end)
] @punctuation.special

(builtin) @function.builtin

(builtin
  "%" @function.builtin)

(fun_expr
  pats: (pattern_fun
    (ident) @variable.parameter))

(applicative
  t1: (applicative
    .
    (record_operand
      (atom
        (ident))) @function))

(applicative
  t1: (applicative
    .
    (record_operand
      (record_operation_chain)) @function))

(str_chunks) @string

(field_path_elem) @property

(infix_expr
  op: (infix_b_op_6)
  t2: (infix_expr
    (applicative
      .
      (record_operand
        (record_operation_chain) @function))))
