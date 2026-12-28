; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

([
  (field)
  (field_identifier)
] @variable.member
  )

((variable) @variable
  )

(function_call
  function: (identifier) @function
  )

(method_call
  method: (selector_expression
    field: (field_identifier) @function
    ))

(function_call
  function: (identifier) @function.builtin
  (#any-of? @function.builtin
    "and" "call" "html" "index" "slice" "js" "len" "not" "or" "print" "printf" "println" "urlquery"
    "eq" "ne" "lt" "ge" "gt" "ge"))

([
  "|"
  "="
  ":="
] @operator
  )

([
  "."
  ","
] @punctuation.delimiter
  )

([
  "{{"
  "}}"
  "{{-"
  "-}}"
] @punctuation.special
  )

([
  ")"
  "("
] @punctuation.bracket
  )

(if_action
  [
    "if"
    "else"
    "end"
  ] @keyword.conditional
  )

(range_action
  [
    "range"
    "else"
    "end"
  ] @keyword.repeat
  )

(template_action
  "template" @function.builtin
  )

(block_action
  [
    "block"
    "end"
  ] @keyword.directive
  )

(define_action
  [
    "define"
    "end"
  ] @keyword.directive.define
  )

(with_action
  [
    "with"
    "else"
    "end"
  ] @keyword.conditional
  )

(continue_action
  "continue" @keyword.repeat
  )

(break_action
  "break" @keyword.repeat
  )

([
  (interpreted_string_literal)
  (raw_string_literal)
] @string
  )

((rune_literal) @string.special.symbol
  )

((escape_sequence) @string.escape
  )

([
  (int_literal)
  (imaginary_literal)
] @number
  )

((float_literal) @number.float
  )

([
  (true)
  (false)
] @boolean
  )

((nil) @constant.builtin
  )

((comment) @comment
  )
