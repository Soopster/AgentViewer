import type { GitSummary } from '../gitProvider'
import { createSharedPoll, sharedJson } from './poll'

export async function readGitSummary(cwd: string): Promise<GitSummary | null> {
  const result = await sharedJson(`/api/git?${new URLSearchParams({ action: 'summary', cwd })}`, 1000)
  if (!result.ok) throw new Error(`Git summary answered ${result.status}`)
  return (result.body as { summary?: GitSummary } | null)?.summary ?? null
}

const polls = new Map<string, ReturnType<typeof createSharedPoll<GitSummary | null>>>()

/** The Omni bar and composer share one Git summary poll per working directory. */
export function subscribeGitSummary(cwd: string, listener: (summary: GitSummary | null) => void): () => void {
  let poll = polls.get(cwd)
  if (!poll) {
    poll = createSharedPoll(
      () => readGitSummary(cwd),
      5000,
      { maxMs: 30_000 },
      (current, previous) => JSON.stringify(current) !== JSON.stringify(previous),
    )
    polls.set(cwd, poll)
  }
  const unsubscribe = poll.subscribe(listener)
  return () => {
    unsubscribe()
    if (poll.idle && polls.get(cwd) === poll) polls.delete(cwd)
  }
}
