; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(identifier) @variable

(qualifiedAccessExpr
  (identifier) @function.method.call
  .
  (argumentList))

(qualifiedAccessExpr
  (identifier) @variable.member .)

[
  "??"
  "@"
  "="
  "<"
  ">"
  "!"
  "=="
  "!="
  "<="
  ">="
  "&&"
  "||"
  "+"
  "-"
  "**"
  "*"
  "/"
  "~/"
  "%"
  "|>"
  "..."
  "...?"
  "!!"
  "|"
] @operator

(memberPredicate
  [
    "[["
    "]]"
  ] @punctuation.bracket)

[
  ","
  ":"
  "."
  "?."
  "->"
] @punctuation.delimiter

[
  "("
  ")"
  "["
  "]"
  "{"
  "}"
] @punctuation.bracket

(clazz
  (identifier) @type.definition)

(typeAlias
  (identifier) @type.definition)

((identifier) @type
  (#match? @type "^[A-Z]"))

(typeArgumentList
  [
    "<"
    ">"
  ] @punctuation.bracket)

(classMethod
  (methodHeader
    (identifier) @function.method))

(objectMethod
  (methodHeader
    (identifier) @function.method))

(classProperty
  (identifier) @property)

(objectProperty
  (identifier) @property)

(parameterList
  (typedIdentifier
    (identifier) @variable.parameter))

(objectBodyParameters
  (typedIdentifier
    (identifier) @variable.parameter))

[
  (stringConstant)
  (slStringLiteralExpr)
  (mlStringLiteralExpr)
] @string

[
  (escapeSequence)
  (mlStringContinuation)
] @string.escape

(thisType) @type.builtin

(intLiteralExpr) @number

(floatLiteralExpr) @number.float

(stringInterpolation
  [
    "\\("
    "\\#("
    "\\##("
    "\\###("
    "\\####("
    "\\#####("
    "\\######("
  ] @punctuation.special
  ")" @punctuation.special)

(nullableType
  "?" @punctuation.special)

[
  (lineComment)
  (blockComment)
] @comment

(docComment) @comment.documentation

(shebangComment) @keyword.directive

[
  "let"
  "out"
] @keyword

"for" @keyword.repeat

"function" @keyword.function

[
  "as"
  "in"
  "is"
  "new"
] @keyword.operator

[
  "typealias"
  "class"
  "module"
] @keyword.type

[
  "import"
  "import*"
  "amends"
  "extends"
] @keyword.import

[
  "when"
  "if"
  "else"
] @keyword.conditional

[
  (modifier)
  "abstract"
  "external"
] @keyword.modifier

(importExpr
  [
    "import"
    "import*"
  ] @function.builtin)

(moduleExpr
  "module" @type.builtin)

[
  (outerExpr)
  "super"
  (thisExpr)
] @variable.builtin

[
  "read"
  "read?"
  "read*"
  "throw"
  "trace"
] @function.builtin

(nullLiteralExpr) @constant.builtin

[
  (falseLiteralExpr)
  (trueLiteralExpr)
] @boolean

(newExpr
  (declaredType
    (qualifiedIdentifier
      (identifier) @constructor .)))
