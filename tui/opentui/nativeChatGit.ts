import { highlightCodeLine, languageForPath } from './app/codeHighlight'
import { bold, fg, StyledText, type CliRenderer } from '@opentui/core'
import { runGitCommandStrict } from '../../lib/gitNodeProvider'
import { isConflictEntry, parseStatusEntries, renameLabel } from '../../lib/gitWorkspaceStatus'
import { fitText } from './textLayout'
import { chatTheme, clean, print } from './nativeChatTranscript'

function status(renderer: CliRenderer, raw: string, all: boolean) {
  const theme = chatTheme(renderer)
  const [branch, ...paths] = raw.split('\n')
  if (!branch?.startsWith('## ')) throw Error('Unable to read Git branch and status')
  const entries = parseStatusEntries(paths)
  const label = (entry: (typeof entries)[number]) =>
    clean(entry.previousPath ? renameLabel(entry.previousPath, entry.path) : entry.path).replace(/[\n\t]/g, ' ')
  const groups = [
    { name: 'Conflicts', color: theme.red, rows: [] as typeof entries },
    { name: 'Staged', color: theme.green, rows: [] as typeof entries },
    { name: 'Unstaged', color: theme.amber, rows: [] as typeof entries },
    { name: 'Untracked', color: theme.violet, rows: [] as typeof entries },
  ] as const
  const [conflicts, staged, unstaged, untracked] = groups
  for (const entry of entries) {
    if (isConflictEntry(entry.x, entry.y)) conflicts.rows.push(entry)
    else if (entry.x === '?') untracked.rows.push(entry)
    else {
      if (entry.x !== ' ') staged.rows.push(entry)
      if (entry.y !== ' ') unstaged.rows.push(entry)
    }
  }
  const parts = [bold(fg(theme.cyan)('Git · ' + clean(branch.slice(3)).replace('...', ' → ')))]
  if (!entries.length) parts.push(fg(theme.green)(' · Clean'))
  let collapsed = false
  for (const { name, color, rows } of groups) {
    if (!rows.length) continue
    parts.push(bold(fg(color)('\n' + name + ' ' + rows.length)))
    if (all) continue
    const examples = rows.length <= 2 ? rows : [rows[0]!, rows.at(-1)!]
    for (const entry of examples) {
      const code = rows === staged.rows ? entry.x : rows === unstaged.rows ? entry.y : entry.x + entry.y
      parts.push(fg(color)('\n  ' + code.padEnd(2) + ' '), fg(theme.text)(fitText(label(entry), renderer.width - 5).trimEnd()))
    }
    if (rows.length > examples.length) collapsed = true
  }
  if (collapsed) parts.push(fg(theme.muted)('\n/git all · list all ' + entries.length + ' paths'))
  print(renderer, new StyledText(parts))
  // Keep individual native scrollback surfaces bounded even for large trees.
  if (all)
    for (let start = 0; start < entries.length; start += 80) {
      const chunks = entries.slice(start, start + 80).flatMap((entry, i) => {
        const { x, y } = entry
        const conflict = isConflictEntry(x, y)
        return [
          fg(conflict ? theme.red : x === '?' ? theme.violet : theme.green)((i ? '\n' : '') + x),
          fg(conflict ? theme.red : y === '?' ? theme.violet : theme.amber)(y + ' '),
          fg(theme.text)(label(entry)),
        ]
      })
      print(renderer, new StyledText(chunks))
    }
}

export async function showChatGit(renderer: CliRenderer, cwd: string, command: '/git' | '/git all' | '/diff') {
  const theme = chatTheme(renderer)
  const git = (...args: string[]) => runGitCommandStrict(cwd, ['--no-pager', '--no-optional-locks', ...args])
  if (command !== '/diff') return status(renderer, await git('status', '--porcelain=v1', '--branch', '-u'), command === '/git all')
  const sections = await Promise.all(
    [true, false].map(async (staged) => {
      const patch = await git('diff', '--no-color', '--no-ext-diff', '--no-textconv', ...(staged ? ['--cached'] : []), '--')
      return patch ? (staged ? 'Staged' : 'Unstaged') + '\n' + patch : ''
    }),
  )

  const lines = sections.filter(Boolean).join('\n').split('\n')
  if (!lines[0]) return print(renderer, 'No staged or unstaged tracked changes', theme.muted)
  const parts = []
  let lang: ReturnType<typeof languageForPath> = null
  let hunk: { before: number; after: number } | undefined
  for (const raw of lines.slice(0, 80)) {
    const line = clean(raw.length > 500 ? raw.slice(0, 499) + '…' : raw)
    const prefix: string = parts.length ? '\n' : ''
    const start = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/)
    if (start) hunk = { before: Number(start[1]), after: Number(start[2]) }
    else if (hunk && /^[+ -]/.test(line)) {
      const sign = line[0]!
      const number = sign === '-' ? hunk.before : hunk.after
      if (sign !== '-') hunk.after++
      if (sign !== '+') hunk.before++
      const color = sign === '-' ? theme.red : sign === '+' ? theme.green : theme.dim
      parts.push(fg(color)(prefix + String(number).padStart(4) + ' ' + sign))
      const code = line.slice(1)
      if (lang && sign !== '-') for (const part of highlightCodeLine(code, lang, theme)) parts.push(fg(part.fg)(part.text))
      else parts.push(fg(sign === '-' ? theme.muted : theme.text)(code))
      continue
    } else if (!line.startsWith('\\')) hunk = undefined
    if (line.startsWith('diff --git')) lang = null
    if (line.startsWith('+++ b/')) lang = languageForPath(line.slice(6).trimEnd())
    parts.push(fg(start || line.startsWith('diff --git') ? theme.cyan : line === 'Staged' || line === 'Unstaged' ? theme.amber : theme.muted)(prefix + line))
  }
  if (lines.length > 80) parts.push(fg(theme.amber)('\n… ' + (lines.length - 80) + ' more lines · open Git in the full TUI'))
  print(renderer, new StyledText(parts))
}
