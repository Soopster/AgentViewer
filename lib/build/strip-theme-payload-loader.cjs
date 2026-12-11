// Browser build only (see next.config.ts): a theme pack's colours reach the page
// as the /themes.css stylesheet, and its terminal palettes are for the TUI, so
// neither belongs in the JavaScript. Ids, labels and categories stay.

// A double- or single-quoted string literal.
const STRING = `(?:"(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*')`

/** The index after the `}` closing the object that opens at `start`, skipping strings. */
function objectEnd(source, start) {
  let depth = 0
  const token = new RegExp(`${STRING}|[{}]`, 'g')
  token.lastIndex = start
  for (let match; (match = token.exec(source));) {
    if (match[0] === '{') depth++
    else if (match[0] === '}' && --depth === 0) return token.lastIndex
  }
  throw new Error('strip-theme-payload: unbalanced tui object')
}

module.exports = function stripThemePayload(source) {
  let out = source
    .replace(new RegExp(`\\brules:\\s*${STRING},?`, 'g'), '')
    .replace(new RegExp(`\\bcss:\\s*${STRING}`, 'g'), 'css: "@server"')
  for (let match; (match = /\btui:\s*\{/.exec(out));) {
    const end = objectEnd(out, match.index + match[0].length - 1)
    out = out.slice(0, match.index) + out.slice(out[end] === ',' ? end + 1 : end)
  }
  return out
}
