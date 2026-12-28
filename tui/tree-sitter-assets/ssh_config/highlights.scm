; From https://github.com/nvim-treesitter/nvim-treesitter (Apache-2.0), rewritten by scripts/updateTreeSitterGrammars.mjs

(string) @string

(pattern) @string.regexp

(token) @character

[
  (number)
  (bytes)
  (time)
] @number

[
  (kex)
  (mac)
  (cipher)
  (key_sig)
] @variable.parameter

[
  "yes"
  "no"
  "ask"
  "auto"
  "none"
  "any"
  "always"
  "autoask"
  "md5"
  "sha256"
  "unbound"
  "host-bound"
  "force"
  "subsystem"
  "default"
  "accept-new"
  "off"
  "point-to-point"
  "ethernet"
  (ipqos)
  (verbosity)
  (facility)
  (authentication)
] @constant.builtin

(uri) @string.special.url

[
  "Host"
  "Match"
] @keyword

(parameter
  keyword: _ @keyword)

(host_declaration
  argument: _ @module)

(match_declaration
  (condition
    criteria: _ @attribute))

"all" @attribute

[
  "SSH_AUTH_SOCK"
  (variable)
] @constant

(comment) @comment

[
  "${"
  "}"
] @punctuation.special

[
  "\""
  ","
  ":"
  "@"
] @punctuation.delimiter

[
  "="
  "!"
  "+"
  "-"
  "^"
] @operator

[
  "*"
  "?"
] @character.special
