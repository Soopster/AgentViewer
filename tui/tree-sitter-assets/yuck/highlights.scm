; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(list
  (symbol) @tag)

(list
  .
  (symbol) @keyword.import
  (#eq? @keyword.import "include"))

(list
  .
  (symbol) @keyword
  (#any-of? @keyword
    "defwindow" "defwidget" "defvar" "defpoll" "deflisten" "geometry" "children" "struts"))

(loop_widget
  .
  "for" @keyword.repeat
  .
  (symbol) @variable
  .
  "in" @keyword.operator)

(loop_widget
  .
  "for" @keyword.repeat
  .
  (symbol) @variable
  .
  "in" @keyword.operator
  .
  (symbol) @variable)

(list
  .
  (symbol) @tag.builtin
  (#any-of? @tag.builtin
    "box" "button" "calendar" "centerbox" "checkbox" "circular-progress" "color-button"
    "color-chooser" "combo-box-text" "eventbox" "expander" "graph" "image" "input" "label" "literal"
    "overlay" "progress" "revealer" "scale" "scroll" "transform"))

(ident) @variable

(array
  (symbol) @variable)

((ident) @variable.builtin
  (#any-of? @variable.builtin
    "EWW_TEMPS" "EWW_RAM" "EWW_DISK" "EWW_BATTERY" "EWW_CPU" "EWW_NET" "EWW_TIME" "EWW_CONFIG_DIR"
    "EWW_CMD" "EWW_EXECUTABLE"))

(keyword) @property

(json_access
  (_)
  "["
  (simplexpr
    (ident) @property))

(json_safe_access
  (_)
  "?."
  "["
  (simplexpr
    (ident) @property))

(json_dot_access
  (index) @property)

(json_safe_dot_access
  (index) @property)

(json_object
  (simplexpr
    (ident) @property))

(function_call
  name: (ident) @function.call)

[
  "+"
  "-"
  "*"
  "/"
  "%"
  "||"
  "&&"
  "=="
  "!="
  "=~"
  ">"
  "<"
  ">="
  "<="
  "!"
  "?:"
] @operator

[
  ":"
  "."
  ","
  "?."
] @punctuation.delimiter

[
  "{"
  "}"
  "["
  "]"
  "("
  ")"
] @punctuation.bracket

(ternary_expression
  [
    "?"
    ":"
  ] @keyword.conditional.ternary)

(number) @number

(float) @number.float

(boolean) @boolean

[
  (string_fragment)
  "\""
  "'"
  "`"
] @string

(string_interpolation
  "${" @punctuation.special
  "}" @punctuation.special)

(escape_sequence) @string.escape

(comment) @comment
