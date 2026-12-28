; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(tag_name) @tag

(comment) @comment

(attribute_name) @tag.attribute

((attribute
  (quoted_attribute_value) @string)
  )

((element
  (text) @markup.heading
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "title"))

((element
  (text) @markup.heading
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "h1"))

((element
  (text) @markup.heading
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "h2"))

((element
  (text) @markup.heading
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "h3"))

((element
  (text) @markup.heading
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "h4"))

((element
  (text) @markup.heading
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "h5"))

((element
  (text) @markup.heading
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "h6"))

((element
  (text) @markup.strong
  (end_tag
    (tag_name) @_tag))
  (#any-of? @_tag "strong" "b"))

((element
  (text) @markup.italic
  (end_tag
    (tag_name) @_tag))
  (#any-of? @_tag "em" "i"))

((element
  (text) @markup.strikethrough
  (end_tag
    (tag_name) @_tag))
  (#any-of? @_tag "s" "del"))

((element
  (text) @markup.underline
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "u"))

((element
  (text) @markup.raw
  (end_tag
    (tag_name) @_tag))
  (#any-of? @_tag "code" "kbd"))

((element
  (text) @markup.link.label
  (end_tag
    (tag_name) @_tag))
  (#eq? @_tag "a"))

((attribute
  (attribute_name) @_attr
  (quoted_attribute_value
    (attribute_value) @string.special.url))
  (#any-of? @_attr "href" "src")
  )

[
  "<"
  ">"
  "</"
  "/>"
] @tag.delimiter

"=" @operator

(doctype) @constant

"<!" @tag.delimiter

(entity) @character.special

[
  "as"
  "key"
  "html"
  "snippet"
  "render"
] @keyword

"const" @keyword

[
  "if"
  "else if"
  "else"
  "then"
] @keyword.conditional

"each" @keyword.repeat

[
  "await"
  "then"
] @keyword.coroutine

"catch" @keyword.exception

"debug" @keyword.debug

[
  "{"
  "}"
] @punctuation.bracket

[
  "#"
  ":"
  "/"
  "@"
] @tag.delimiter
