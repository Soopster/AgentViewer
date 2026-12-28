; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(command_name) @function

(caption
  command: _ @function)

(text_mode
  command: _ @function
  content: (curly_group
    (_)))

(placeholder) @variable

(key_value_pair
  key: (_) @variable.parameter
  value: (_))

(curly_group_spec
  (text) @variable.parameter)

(curly_group_value
  (value_literal) @constant)

(brack_group_argc) @variable.parameter

[
  (operator)
  "="
  "_"
  "^"
] @operator

"\\item" @punctuation.special

(delimiter) @punctuation.delimiter

(math_delimiter
  left_command: _ @punctuation.delimiter
  left_delimiter: _ @punctuation.delimiter
  right_command: _ @punctuation.delimiter
  right_delimiter: _ @punctuation.delimiter)

[
  "["
  "]"
  "{"
  "}"
] @punctuation.bracket

(begin
  command: _ @module
  name: (curly_group_text
    (text) @label))

(end
  command: _ @module
  name: (curly_group_text
    (text) @label))

(new_command_definition
  command: _ @function.macro)

(old_command_definition
  command: _ @function.macro)

(let_command_definition
  command: _ @function.macro)

(environment_definition
  command: _ @function.macro
  name: (curly_group_text
    (_) @label))

(theorem_definition
  command: _ @function.macro
  name: (curly_group_text_list
    (_) @label))

(paired_delimiter_definition
  command: _ @function.macro
  declaration: (curly_group_command_name
    (_) @function))

(counter_declaration
  command: _ @function.macro
  counter: (curly_group_word
    (word) @variable)
  supercounter: (brack_group_word
    (word) @variable)?)

(counter_within_declaration
  command: _ @function.macro
  counter: (curly_group_word
    (word) @variable)
  supercounter: (curly_group_word
    (word) @variable))

(counter_without_declaration
  command: _ @function.macro
  counter: (curly_group_word
    (word) @variable)
  supercounter: (curly_group_word
    (word) @variable))

(counter_value
  command: _ @function.macro
  counter: (curly_group_word
    (word) @variable))

(counter_definition
  command: _ @function.macro
  counter: (curly_group_word
    (word) @variable))

(counter_addition
  command: _ @function.macro
  counter: (curly_group_word
    (word) @variable))

(counter_increment
  command: _ @function.macro
  counter: (curly_group_word
    (word) @variable))

(counter_typesetting
  command: _ @function.macro
  counter: (curly_group_word
    (word) @variable))

(label_definition
  command: _ @function.macro
  name: (curly_group_label
    (_) @markup.link))

(label_reference_range
  command: _ @function.macro
  from: (curly_group_label
    (_) @markup.link)
  to: (curly_group_label
    (_) @markup.link))

(label_reference
  command: _ @function.macro
  names: (curly_group_label_list
    (_) @markup.link))

(label_number
  command: _ @function.macro
  name: (curly_group_label
    (_) @markup.link)
  number: (_) @markup.link)

(citation
  command: _ @function.macro
  keys: (curly_group_text_list) @markup.link)

((hyperlink
  command: _ @function
  uri: (curly_group_uri
    (_) @markup.link.url)) @_hyperlink
  )

(glossary_entry_definition
  command: _ @function.macro
  name: (curly_group_text
    (_) @markup.link))

(glossary_entry_reference
  command: _ @function.macro
  name: (curly_group_text
    (_) @markup.link))

(acronym_definition
  command: _ @function.macro
  name: (curly_group_text
    (_) @markup.link))

(acronym_reference
  command: _ @function.macro
  name: (curly_group_text
    (_) @markup.link))

(color_definition
  command: _ @function.macro
  name: (curly_group_text
    (_) @markup.link))

(color_reference
  command: _ @function.macro
  name: (curly_group_text
    (_) @markup.link)?)

(title_declaration
  command: _ @module
  text: (curly_group
    (_) @markup.heading))

(title_declaration
  options: (brack_group
    (_) @markup.heading))

(author_declaration
  command: _ @module
  authors: (curly_group_author_list
    (author)+ @markup.heading))

(chapter
  command: _ @module
  text: (curly_group
    (_) @markup.heading))

(chapter
  toc: (brack_group
    (_) @markup.heading))

(part
  command: _ @module
  text: (curly_group
    (_) @markup.heading))

(part
  toc: (brack_group
    (_) @markup.heading))

(section
  command: _ @module
  text: (curly_group
    (_) @markup.heading))

(section
  toc: (brack_group
    (_) @markup.heading))

(subsection
  command: _ @module
  text: (curly_group
    (_) @markup.heading))

(subsection
  toc: (brack_group
    (_) @markup.heading))

(subsubsection
  command: _ @module
  text: (curly_group
    (_) @markup.heading))

(subsubsection
  toc: (brack_group
    (_) @markup.heading))

(paragraph
  command: _ @module
  text: (curly_group
    (_) @markup.heading))

(paragraph
  toc: (brack_group
    (_) @markup.heading))

(subparagraph
  command: _ @module
  text: (curly_group
    (_) @markup.heading))

(subparagraph
  toc: (brack_group
    (_) @markup.heading))

(generic_environment
  (begin
    name: (curly_group_text
      (text) @label)
    (#eq? @label "frame"))
  .
  (curly_group
    (_) @markup.heading))

((generic_command
  command: (command_name) @_name
  arg: (curly_group
    (_) @markup.heading))
  (#eq? @_name "\\frametitle"))

((generic_command
  command: (command_name) @_name
  arg: (curly_group
    (_) @markup.italic))
  (#any-of? @_name "\\emph" "\\textit" "\\mathit"))

((generic_command
  command: (command_name) @_name
  arg: (curly_group
    (_) @markup.strong))
  (#any-of? @_name "\\textbf" "\\mathbf"))

(generic_command
  (command_name) @keyword.conditional
  (#match? @keyword.conditional "^\\\\if[a-zA-Z@]+$"))

(generic_command
  (command_name) @keyword.conditional
  (#any-of? @keyword.conditional "\\fi" "\\else"))

(class_include
  command: _ @keyword.import
  path: (curly_group_path) @string)

(package_include
  command: _ @keyword.import
  paths: (curly_group_path_list) @string)

(latex_include
  command: _ @keyword.import
  path: (curly_group_path) @string.special.path)

(verbatim_include
  command: _ @keyword.import
  path: (curly_group_path) @string.special.path)

(import_include
  command: _ @keyword.import
  directory: (curly_group_path) @string.special.path
  file: (curly_group_path) @string.special.path)

(bibstyle_include
  command: _ @keyword.import
  path: (curly_group_path) @string)

(bibtex_include
  command: _ @keyword.import
  paths: (curly_group_path_list) @string.special.path)

(biblatex_include
  "\\addbibresource" @keyword.import
  glob: (curly_group_glob_pattern) @string.regexp)

(graphics_include
  command: _ @keyword.import
  path: (curly_group_path) @string.special.path)

(svg_include
  command: _ @keyword.import
  path: (curly_group_path) @string.special.path)

(inkscape_include
  command: _ @keyword.import
  path: (curly_group_path) @string.special.path)

(tikz_library_import
  command: _ @keyword.import
  paths: (curly_group_path_list) @string)

[
  (displayed_equation)
  (inline_formula)
] @markup.math

(math_environment
  (_) @markup.math)

[
  (line_comment)
  (block_comment)
  (comment_environment)
] @comment

((line_comment) @keyword.directive
  (#match? @keyword.directive "^\\% !TeX"))

((line_comment) @keyword.directive
  (#match? @keyword.directive "^\\%&"))
