// What the collapsed island says, in both renderers: the most urgent state and how many are in it, with
// the full count for its label and tooltip.
import type { ActivityStatus } from '../../lib/plugins/activityFeed'

const BY_URGENCY: ReadonlyArray<[ActivityStatus, (count: number) => string]> = [
  ['needs-input', (count) => `${count} ${count === 1 ? 'needs' : 'need'} input`],
  ['error', (count) => `${count} ${count === 1 ? 'error' : 'errors'}`],
  ['running', (count) => `${count} running`],
  ['waiting', (count) => `${count} waiting`],
  ['success', (count) => `${count} done`],
  ['info', (count) => `${count} ${count === 1 ? 'update' : 'updates'}`],
]

export function summarizeActivities(
  items: ReadonlyArray<{ status: ActivityStatus; context?: { readonly unread?: boolean } }>,
): { status: ActivityStatus; count: number; label: string; brief: string; full: string } | null {
  const unread = items.filter((item) => item.context?.unread).length
  const parts = BY_URGENCY.flatMap(([status, words]) => {
    const count = items.filter((item) => item.status === status && !item.context?.unread).length
    return count ? [{ status, count, label: words(count) }] : []
  })
  // Turns that ended unseen are the person's next thing to do, after anything still live.
  if (unread) {
    const at = parts.findIndex((part) => part.status === 'success' || part.status === 'info')
    parts.splice(at < 0 ? parts.length : at, 0, { status: 'success', count: unread, label: `${unread} to review` })
  }
  // The two most urgent states: what needs you, and what is still going.
  return parts[0]
    ? {
        ...parts[0],
        brief: parts
          .slice(0, 2)
          .map((part) => part.label)
          .join(' · '),
        full: parts.map((part) => part.label).join(', '),
      }
    : null
}

/** An agent's scratch folder, which would otherwise be most of a command's length. */
export function shortenScratchPaths(text: string): string {
  return text.replace(/(?:\/private)?\/tmp\/claude-\d+\/[^/\s]+\/[0-9a-f-]{36}\/scratchpad/g, 'scratch')
}
