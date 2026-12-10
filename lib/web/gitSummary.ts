import { sharedJson } from './poll'

/** The composer strip, omni bar and dynamic island all ask; each read spawns three `git` processes. */
export const readGitSummaryShared = (cwd: string) =>
  sharedJson(`/api/git?${new URLSearchParams({ action: 'summary', cwd })}`, 4_000)
