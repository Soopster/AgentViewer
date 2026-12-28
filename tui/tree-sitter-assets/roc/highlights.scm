; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(module) @module

(identifier) @variable

(concrete_type) @type

(annotation_type_def
  (annotation_pre_colon
    (identifier) @type))

(annotation_type_def
  (annotation_pre_colon
    (identifier) @function)
  (function_type))

(value_declaration
  (decl_left
    (identifier_pattern
      (identifier) @variable.parameter)))

(field_name) @variable.member

(record_field_pattern
  (_
    (identifier) @variable))

(field_access_expr
  (identifier) @variable.member)

(variable_expr
  (module)
  (identifier) @variable.member)

(line_comment) @comment

(doc_comment) @comment.documentation

[
  "?"
  (arrow)
  (fat_arrow)
  "|"
  ","
  ":"
] @punctuation.delimiter

[
  "("
  ")"
  "{"
  "}"
  "["
  "]"
] @punctuation.bracket

[
  "|"
  "&"
  ".."
  (operator)
] @operator

(wildcard_pattern) @character.special

[
  "if"
  "else"
  "else if"
  (match)
] @keyword.conditional

[
  "for"
  "in"
  "while"
  (break_expr)
] @keyword.repeat

"return" @keyword.return

"crash" @keyword.exception

[
  (as)
  "as"
  (to)
  "var"
] @keyword

[
  "app"
  "expect"
  "hosted"
  "package"
] @keyword

"module" @keyword.type

"import" @keyword.import

(value_declaration
  (decl_left
    (identifier_pattern
      (identifier) @function))
  (expr_body
    (anon_fun_expr)))

(tags_type
  (tag_type) @constructor)

(tag) @constructor

(variable_expr
  (module) @module
  (identifier) @boolean
  (#any-of? @boolean "true" "false")
  (#eq? @module "Bool"))

"dbg" @keyword.debug

(function_call_pnc_expr
  caller: (variable_expr
    (identifier) @function.call))

(function_call_pnc_expr
  caller: (field_access_expr
    (identifier) @function.call .))

(bin_op_expr
  (operator
    "|>") @operator
  (variable_expr
    (identifier) @function))

(argument_patterns
  (identifier_pattern
    (identifier) @variable.parameter))

(argument_patterns
  (_
    (identifier_pattern
      (identifier) @variable.parameter)))

(argument_patterns
  (_
    (_
      (identifier_pattern
        (identifier) @variable.parameter))))

[
  (int)
  (xint)
  (number_with_suffix)
] @number

(float) @number.float

[
  (string)
  (multiline_string)
] @string

(char) @character
