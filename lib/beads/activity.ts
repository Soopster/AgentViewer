// What a tool call did to a Beads board: the CLI run through a shell, or a `beads_*`
// MCP tool. Both transcripts draw the same summary. Browser-safe.
import { shellCommands } from '../github/activity'

export type BeadActivity = { verb: string; id?: string; detail?: string; failed: boolean }

const PAST: Record<string, string> = {
  create: 'Filed issue',
  claim: 'Claimed',
  close: 'Closed',
  release: 'Released',
  reopen: 'Reopened',
  comment: 'Commented on',
  defer: 'Deferred',
  remove: 'Removed',
  update: 'Updated',
  dep: 'Linked dependency',
  depend: 'Linked dependency',
  pour: 'Poured formula',
  squash: 'Squashed',
  burn: 'Burned',
  distill: 'Saved formula from',
  compact: 'Compacted',
  dispatch: 'Dispatched',
  coordinate: 'Handed to a team',
  import: 'Imported issues',
  ready: 'Checked ready work',
  blocked: 'Checked blocked work',
  list: 'Listed issues',
  show: 'Read',
  graph: 'Read the dependency graph',
  stats: 'Read stats',
  gates: 'Checked gates',
}
const IS_ID = /^[a-z]{1,8}-[a-z0-9]{3,}(\.\d+)*$/
const clean = (value: string) =>
  value
    .replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, ' ')
    .trim()
    .slice(0, 200)

function activity(verb: string, args: readonly string[], output: string, failed: boolean): BeadActivity | null {
  const past = PAST[verb]
  if (!past) return null
  const first = args[0] && !args[0].startsWith('-') ? args[0] : undefined
  const made = /(?:Created|Poured \S+ as) (bd-[a-z0-9.]+|[a-z]{1,8}-[a-z0-9.]{3,})/.exec(output)?.[1]
  const id = made ?? (first && IS_ID.test(first) ? first : undefined)
  const detail = verb === 'create' || verb === 'pour' ? first : output.split('\n').find((text) => text.trim())
  return { verb: failed ? `Could not ${verb}` : past, ...(id ? { id } : {}), ...(detail ? { detail: clean(detail) } : {}), failed }
}

/** The command's words after `brumby beads` (however the launcher was spelled), or null. */
function beadsArgs(words: readonly string[]): string[] | null {
  const at = words.indexOf('beads')
  if (at < 1 || at > 3) return null
  return /(^|\/)brumby(\.mjs)?$/.test(words[at - 1]!) ? words.slice(at + 1) : null
}

export function detectBeadActivities(toolName: string, input: unknown, output: string, failed = false): BeadActivity[] {
  const record = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const tool = /(?:^|__|[./])beads_([a-z]+)$/.exec(toolName)?.[1]
  if (tool) {
    const found = activity(tool, [String(record.id ?? record.title ?? record.formula ?? '')].filter(Boolean), output, failed)
    return found ? [found] : []
  }
  if (!/^(bash|shell|exec_command)$/i.test(toolName)) return []
  const command = record.command ?? record.cmd ?? record.script
  if (typeof command !== 'string' || !command.includes('beads')) return []
  const calls = shellCommands(command)
    .map(beadsArgs)
    .filter((args): args is string[] => !!args?.length)
  // A chain has one exit status and one output, so only a lone call can be given either.
  return calls.slice(0, 6).flatMap((args, at) => {
    const found = activity(args[0]!, args.slice(1), calls.length === 1 ? output : '', failed && at === calls.length - 1)
    return found ? [found] : []
  })
}

export const describeBeadActivity = (item: BeadActivity) =>
  [`◈ ${item.verb}`, item.id, item.detail && item.detail !== item.id ? `— ${item.detail}` : ''].filter(Boolean).join(' ')
