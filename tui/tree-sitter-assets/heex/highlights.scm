; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

[
  "-->"
  "/>"
  "<!"
  "<!--"
  "<"
  "</"
  "</:"
  "<:"
  ">"
] @tag.delimiter

[
  "%>"
  "--%>"
  "<%!--"
  "<%"
  "<%#"
  "<%%="
  "<%="
  "{"
  "}"
] @punctuation.special

"=" @operator

(doctype) @constant

(comment) @comment

[
  (tag_name)
  (slot_name)
] @tag

(attribute_name) @tag.attribute

[
  (attribute_value)
  (quoted_attribute_value)
] @string

(component_name
  [
    (module) @type
    (function) @function
    "." @punctuation.delimiter
  ])
