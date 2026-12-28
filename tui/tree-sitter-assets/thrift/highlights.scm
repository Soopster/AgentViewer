; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

((identifier) @variable
  )

[
  "include"
  "cpp_include"
] @keyword.import

(function_definition
  (identifier) @function)

(field
  (identifier) @property)

(function_definition
  (parameters
    (parameter
      (identifier) @variable.parameter)))

(throws
  (parameters
    (parameter
      (identifier) @variable.parameter)))

(typedef_identifier) @type

(struct_definition
  "struct"
  (identifier) @type)

(union_definition
  "union"
  (identifier) @type)

(exception_definition
  "exception"
  (identifier) @type)

(service_definition
  "service"
  (identifier) @type)

(interaction_definition
  "interaction"
  (identifier) @type)

(type
  type: (identifier) @type)

(definition_type
  type: (identifier) @type)

((identifier) @type
  (#match? @type "^[_]*[A-Z]"))

(const_definition
  (identifier) @constant)

((identifier) @constant
  (#match? @constant "^_*[A-Z][A-Z0-9_]+$"))

(enum_definition
  type: (identifier) @type)

(enum_definition
  "{"
  (identifier) @constant)

[
  (primitive)
  "list"
  "map"
  "set"
  "sink"
  "stream"
  "void"
] @type.builtin

(namespace_declaration
  (namespace_scope) @string.special)

(namespace_declaration
  (namespace_scope)
  [
    type: (namespace) @module
    (_
      (identifier) @module)
  ])

(annotation_definition
  (annotation_identifier
    (identifier) @attribute))

(fb_annotation_definition
  "@" @attribute
  (annotation_identifier
    (identifier) @attribute)
  (identifier)? @attribute)

(namespace_uri
  (string) @attribute)

[
  "="
  "&"
] @operator

"throws" @keyword.exception

[
  "extends"
  "uri"
  "const"
] @keyword

[
  "enum"
  "struct"
  "union"
  "senum"
  "interaction"
  "namespace"
  "service"
  "typedef"
  "exception"
] @keyword.type

[
  "cocoa_prefix"
  "cpp_namespace"
  "csharp_namespace"
  "delphi_namespace"
  "java_package"
  "perl_package"
  "php_namespace"
  "py_module"
  "ruby_namespace"
  "smalltalk_category"
  "smalltalk_prefix"
  "xsd_all"
  "xsd_attrs"
  "xsd_namespace"
  "xsd_nillable"
  "xsd_optional"
] @keyword

[
  "package"
  "performs"
] @keyword

[
  "async"
  "oneway"
] @keyword.coroutine

[
  "client"
  "idempotent"
  "optional"
  "permanent"
  "readonly"
  "required"
  "safe"
  "server"
  "stateful"
  "transient"
] @keyword.modifier

(string) @string

(escape_sequence) @string.escape

(namespace_uri
  (string) @string.special.url)

(number) @number

(double) @number.float

(boolean) @boolean

(typedef_identifier) @type.definition

"*" @punctuation.special

[
  "{"
  "}"
  "("
  ")"
  "["
  "]"
  "<"
  ">"
] @punctuation.bracket

[
  "."
  ","
  ";"
  ":"
] @punctuation.delimiter

(comment) @comment

((comment) @comment.documentation
  (#match? @comment.documentation "^/[*][*][^*][^]*[*]/$"))

((comment) @comment.documentation
  (#match? @comment.documentation "^///[^/]"))

((comment) @comment.documentation
  (#match? @comment.documentation "^///$"))

((comment) @keyword.directive
  (#match? @keyword.directive "#![^]*"))
