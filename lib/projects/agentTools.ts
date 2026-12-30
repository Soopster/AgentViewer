// What a project's agents can do, for the in-app tools and `brumby project` alike. The
// caller's session says which project it is in and whether it coordinates it or is one of its threads.
import type { AgentProvider } from '../types'
import { describeThread, THREAD_GROUPS, threadGroup, type ProjectOperation } from './model'
import { conversationText } from './conversation'
import { listNotes } from './memory'
import { applyProject, findThread, hostAlive, resolveProject } from './service'
import { projectForSession } from './store'

export type ProjectCaller = { sessionId?: string; project?: string }
export const PROJECT_TOOLS = [
  'start_thread',
  'message_thread',
  'read_thread',
  'list_threads',
  'stop_thread',
  'resolve_thread',
  'reopen_thread',
  'suggest_thread',
  'remember',
  'recall',
  'forget',
  'schedule',
  'recommend_setup',
  'update_project',
  'deliver',
  'watch_pull_request',
  'add_repository',
] as const
/** These change the project the person set up, so the provider asks them as it would for any other tool. */
export const ASKED_TOOLS: readonly string[] = ['update_project']
export type ProjectToolName = (typeof PROJECT_TOOLS)[number]
/** A thread does its own work; starting, stopping and scheduling belong to the coordinator. */
const THREAD_TOOLS: readonly ProjectToolName[] = [
  'remember',
  'recall',
  'forget',
  'list_threads',
  'read_thread',
  'deliver',
  'watch_pull_request',
  'add_repository',
]

const text = (value: unknown) => (typeof value === 'string' ? value : '')

export async function runProjectTool(name: ProjectToolName, args: Record<string, unknown>, caller: ProjectCaller): Promise<string> {
  const membership = caller.sessionId ? await projectForSession(caller.sessionId) : null
  const reference = caller.project || text(args.project)
  if (!membership && !reference) throw new Error('This session is not part of a project')
  if (membership?.thread && !THREAD_TOOLS.includes(name))
    throw new Error("Only the project's coordinator can do that. Say what you need in your final message; it is sent to the coordinator.")
  const project = membership?.project ?? (await resolveProject(reference))
  const apply = async (operation: ProjectOperation) => (await applyProject(operation)).message
  const id = project.id,
    thread = text(args.thread),
    now = Date.now()
  switch (name) {
    case 'start_thread':
      return `${await apply({ type: 'start-thread', project: id, title: text(args.title), task: text(args.task), ...(text(args.repository) ? { repository: text(args.repository) } : {}), ...(args.worktree === false ? { worktree: false } : {}), ...(text(args.base) ? { base: text(args.base) } : {}), agent: { ...(text(args.provider) ? { provider: text(args.provider) as AgentProvider } : {}), ...(text(args.model) ? { model: text(args.model) } : {}), ...(text(args.effort) ? { effort: text(args.effort) } : {}) } })}. Its report will start your next turn; do not wait for it.`
    case 'message_thread':
      return apply({ type: 'message-thread', project: id, thread, text: text(args.text) })
    case 'stop_thread':
      return apply({ type: 'stop-thread', project: id, thread })
    case 'resolve_thread':
      return apply({ type: 'resolve-thread', project: id, thread })
    case 'reopen_thread':
      return apply({ type: 'reopen-thread', project: id, thread })
    case 'suggest_thread':
      return apply({ type: 'suggest', project: id, title: text(args.title), task: text(args.task) })
    case 'remember':
      return apply({ type: 'remember', project: id, title: text(args.title), text: text(args.text) })
    case 'forget':
      return apply({ type: 'forget', project: id, name: text(args.note) })
    // An agent may propose recurring spend; only a person turns it on.
    case 'schedule':
      return apply({ type: 'schedule', project: id, name: text(args.name), when: text(args.when), prompt: text(args.text), enabled: false })
    case 'recommend_setup': {
      const why = text(args.why) ? { why: text(args.why).slice(0, 300) } : {},
        kind = text(args.kind)
      return apply({
        type: 'recommend',
        project: id,
        item:
          kind === 'repository'
            ? { kind, path: text(args.path), ...why }
            : kind === 'schedule'
              ? { kind, name: text(args.name), when: text(args.when), prompt: text(args.text), ...why }
              : { kind: kind as 'instructions', text: text(args.text), ...why },
      })
    }
    case 'update_project': {
      const add = text(args.add_repository ?? args['add-repository']),
        remove = text(args.remove_repository ?? args['remove-repository'])
      const repositories = add || remove ? { repositories: [...project.repositories.filter((item) => item !== remove), ...(add ? [add] : [])] } : {}
      const patch = {
        ...(text(args.goal) ? { goal: text(args.goal) } : {}),
        ...(text(args.instructions) ? { instructions: text(args.instructions) } : {}),
        ...repositories,
      }
      if (!Object.keys(patch).length) throw new Error('Say what to change: goal, instructions, or a repository to add or remove')
      return apply({ type: 'update', project: id, patch })
    }
    case 'deliver': {
      if (!caller.sessionId) throw new Error('Attach files from the project itself; deliver is for its agents')
      return apply({ type: 'deliver', project: id, path: text(args.path), session: caller.sessionId })
    }
    case 'watch_pull_request':
      return apply({ type: 'update-thread', project: id, thread: membership?.thread?.id ?? thread, patch: { watch: args.watch !== false } })
    case 'add_repository': {
      const target = membership?.thread?.id ?? thread
      if (!target) throw new Error('Only a thread adds a repository for itself. To add one for every thread, use update_project.')
      return apply({ type: 'add-repository', project: id, thread: target, repository: text(args.repository) })
    }
    case 'list_threads': {
      const rows = project.threads
        .map((item) => ({ item, group: threadGroup(item, now, hostAlive) }))
        .sort((a, b) => THREAD_GROUPS.indexOf(a.group) - THREAD_GROUPS.indexOf(b.group))
      return (
        rows
          .slice(0, 80)
          .map(({ item, group }) => describeThread(item, group))
          .join('\n') + (rows.length > 80 ? `\n…and ${rows.length - 80} more` : '') || 'No threads yet.'
      )
    }
    case 'read_thread': {
      const item = findThread(project, thread)
      const head = [describeThread(item, threadGroup(item, now, hostAlive)), `Task: ${item.task}`]
      if (!item.session) return [...head, 'It has not started yet.'].join('\n\n')
      return [...head, (await conversationText(item.session)) || 'It has said nothing yet.'].join('\n\n')
    }
    case 'recall': {
      const query = text(args.query).toLowerCase(),
        notes = await listNotes(id)
      const found = notes.filter((note) => !query || query.split(/\s+/).every((word) => `${note.title} ${note.content}`.toLowerCase().includes(word)))
      let budget = 14_000
      const lines: string[] = []
      for (const note of found) {
        const body = `${note.name}:\n${note.content.trim()}`
        if (body.length > budget) {
          lines.push(`${note.name}: ${note.title} (too long to include; recall it by name)`)
          continue
        }
        budget -= body.length
        lines.push(body)
      }
      return lines.join('\n\n').slice(0, 15_500) || 'Nothing in project memory matches.'
    }
  }
}
