/**
 * The parts of Spaces both apps draw the same way. No Node imports: the Web's client
 * components import this.
 */

const basename = (value: string) =>
  value
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop() ?? value
const dirname = (value: string) => {
  const parts = value.replace(/[\\/]+$/, '').split(/[\\/]/)
  parts.pop()
  return parts.join('/')
}

/**
 * Two spaces with the same name would read as one. Where their labels would be
 * the same, the one thing that tells them apart is added — the parent folder when they are different checkouts,
 * else a number in the order they were made, since two spaces on one folder differ only by being two.
 */
export function spaceLabels(spaces: readonly { id: string; name: string; cwd: string }[]): Map<string, string> {
  const base = (space: { name: string; cwd: string }) => (space.name === basename(space.cwd) ? space.name : `${space.name} · ${basename(space.cwd)}`)
  const groups = new Map<string, (typeof spaces)[number][]>()
  for (const space of spaces) groups.set(base(space), [...(groups.get(base(space)) ?? []), space])
  const labels = new Map<string, string>()
  for (const [label, group] of groups) {
    if (group.length === 1) {
      labels.set(group[0]!.id, label)
      continue
    }
    const parents = group.map((space) => basename(dirname(space.cwd)))
    const parentsDiffer = new Set(parents).size === group.length
    group.forEach((space, index) => labels.set(space.id, parentsDiffer ? `${label} · ${parents[index]}/` : `${label} ${index + 1}`))
  }
  return labels
}

/**
 * What closing a workspace would discard, read from its saved values: the terminal app's
 * drafts, queued prompts and unsaved editor buffers. Running terminals are live process
 * state, so only the app that holds them can add those.
 */
export function workspaceCloseWarnings(name: string, values: Record<string, unknown>): string[] {
  const lines: string[] = []
  const filled = (value: unknown) => String(value ?? '').trim().length > 0
  if (filled(values.composerDraft) || Object.entries(values).some(([key, value]) => (key.startsWith('draft:') || key.endsWith(':draft')) && filled(value)))
    lines.push(`Discard drafts: ${name}`)
  if (Array.isArray(values.queuedComposerSends) && values.queuedComposerSends.length) lines.push(`Discard queued prompts: ${name}`)
  if (
    Object.entries(values).some(
      ([key, value]) =>
        key.startsWith('editor:') &&
        key.endsWith(':tabs') &&
        Array.isArray(value) &&
        value.some((tab) => tab && typeof tab === 'object' && (tab as { content?: unknown }).content !== (tab as { savedContent?: unknown }).savedContent),
    )
  )
    lines.push(`Discard unsaved editor buffers: ${name}`)
  return lines
}

/** The manager's footer, in both apps. */
export const SPACES_MANAGER_HINT =
  'Arrows select · Enter open · Ctrl+N new workspace · Ctrl+A new space · Ctrl+R rename · Ctrl+X close · Ctrl+←/→ reorder · Esc'
