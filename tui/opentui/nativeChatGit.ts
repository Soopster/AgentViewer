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
  const parts = lines.slice(0, 80).map((line, i) => {
    const color =
      line.startsWith('@@') || line.startsWith('diff --git') ? theme.cyan : line.startsWith('+') ? theme.green : line.startsWith('-') ? theme.red : theme.text
    return fg(color)((i ? '\n' : '') + clean(line.length > 500 ? line.slice(0, 499) + '…' : line))
  })
  if (lines.length > 80) parts.push(fg(theme.amber)('\n… ' + (lines.length - 80) + ' more lines · open Git in the full TUI'))
  print(renderer, new StyledText(parts))
}
