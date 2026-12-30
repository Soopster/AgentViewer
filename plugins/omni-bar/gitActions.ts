// What the Git ▾ beside the repository offers. No renderer imports.
import type { GitSummary } from '../../lib/gitProvider'
import type { PluginShellOverview } from '../../lib/plugins/shellOverview'

export type OmniGitAction = { readonly id: string; readonly label: string; readonly run: () => void }

export function gitActions(overview: PluginShellOverview, git: GitSummary | null): OmniGitAction[] {
  const has = (id: string) => Boolean(overview.commands?.ids.includes(id))
  const command = (id: string, label: string): OmniGitAction[] => (has(id) ? [{ id, label, run: () => overview.commands!.run(id) }] : [])
  const changes = git ? git.modified + git.untracked : 0
  const files = `${changes} changed ${changes === 1 ? 'file' : 'files'}`
  return [
    { id: 'status', label: 'Open Git status', run: () => overview.run('repository') },
    ...(git && overview.copyText ? [{ id: 'copy-branch', label: `Copy branch name · ${git.branch}`, run: () => overview.copyText!(git.branch) }] : []),
    ...command('checkpoints', changes ? `Review changes by turn · ${files}` : 'Review changes by turn'),
    // Only the composer is filled: committing stays the person's to send.
    ...(changes && overview.insertText && overview.snapshot.sessionKey
      ? [
          {
            id: 'ask-commit',
            label: `Ask the agent to commit ${files}`,
            run: () => overview.insertText!('Commit the current changes with a message that says what changed and why. Do not push.'),
          },
        ]
      : []),
    ...command('pull-requests', 'Review pull requests'),
    ...command('github', 'Open GitHub'),
  ]
}
