import { fg, StyledText, type CliRenderer } from '@opentui/core'
import { runGitCommandStrict } from '../../lib/gitNodeProvider'
import { chatTheme, clean, print } from './nativeChatTranscript'

export async function showChatGit(renderer: CliRenderer, cwd: string, diff: boolean) {
  const theme = chatTheme(renderer)
  const git = (...args: string[]) => runGitCommandStrict(cwd, ['--no-pager', '--no-optional-locks', ...args])
  const sections = diff
    ? await Promise.all(
        [true, false].map(async (staged) => {
          const patch = await git('diff', '--no-color', '--no-ext-diff', '--no-textconv', ...(staged ? ['--cached'] : []), '--')
          return patch ? (staged ? 'Staged' : 'Unstaged') + '\n' + patch : ''
        }),
      )
    : [await git('status', '--short', '--branch')]
  const lines = sections.filter(Boolean).join('\n').split('\n')
  if (!lines[0]) return print(renderer, diff ? 'No staged or unstaged tracked changes' : 'No Git status returned', theme.muted)
  const parts = lines.slice(0, 80).map((line, i) => {
    const color =
      !diff || line.startsWith('@@') || line.startsWith('diff --git')
        ? theme.cyan
        : line.startsWith('+')
          ? theme.green
          : line.startsWith('-')
            ? theme.red
            : theme.text
    return fg(color)((i ? '\n' : '') + clean(line.length > 500 ? line.slice(0, 499) + '…' : line))
  })
  if (lines.length > 80) parts.push(fg(theme.amber)('\n… ' + (lines.length - 80) + ' more lines · open Git in the full TUI'))
  print(renderer, new StyledText(parts))
}
