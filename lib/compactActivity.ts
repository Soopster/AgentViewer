import { summarizeShellCommand } from './shellSummary'

export type CompactActivityKind = 'search' | 'read' | 'directory' | 'shell' | 'edit' | 'tool'

export function shellActivityKind(command: string): CompactActivityKind {
  const lookup = summarizeShellCommand(command)
  if (!lookup || / · \d+ more$/.test(lookup.detail)) return 'shell'
  if (lookup.verb === 'Listed') return 'directory'
  if (lookup.verb === 'Read') return 'read'
  if (lookup.verb === 'Searched') return 'search'
  return 'shell'
}

export function formatActivityCounts(counts: Map<CompactActivityKind, number>) {
  const labels = {
    search: ['Searched for', 'pattern', 'patterns'],
    read: ['Read', 'file', 'files'],
    directory: ['Listed', 'directory', 'directories'],
    shell: ['Ran', 'shell command', 'shell commands'],
    edit: ['Edited', 'file', 'files'],
    tool: ['Used', 'other tool', 'other tools'],
  }
  return [...counts]
    .map(([kind, count], index) => {
      const [verb, singular, plural] = labels[kind]
      return `${index ? verb.toLowerCase() : verb} ${count} ${count === 1 ? singular : plural}`
    })
    .join(', ')
}

export function foldedCommandSummary(count: number, command: string): string {
  const firstLine = command
    .trim()
    .split(/\r?\n/, 1)[0]
    .replace(/^\$\s*/, '')
  return (count > 1 ? count + ' tool calls · ' : '') + 'Ran ' + firstLine
}
