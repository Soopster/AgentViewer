// `brumby project <verb>`: a project's operations from a shell. Agents without the in-app
// tools use it, naming their session. It only edits the project; a running Brumby does the work.
import path from 'node:path'
import { PROJECT_TOOLS, runProjectTool, type ProjectToolName } from '../lib/projects/agentTools'
import { THREAD_GROUP_LABELS } from '../lib/projects/model'
import { applyProject, findThread, readProjects, resolveProject } from '../lib/projects/service'

const USAGE = `Usage: brumby project <verb> [options]

  list                                         every project and what needs you
  create "name" [--goal text] [--repository path]... [--provider claude] [--explore] [--attach path]...
  message --project id --text "..."            write to the coordinator
  pause | resume | archive | delete --project id     (delete needs --yes)
  explore | stop-coordinator | restart-coordinator --project id
  set-setup "npm ci" --project id               run in each new worktree before its thread starts ("" for none)
  answer <thread|coordinator> allow|always|reject --project id     answer what it is asking
  delete-thread <id> --yes
  restart-thread <id> --project id             go on in a new session, in the same folder

  start-thread --title t --task t [--provider p] [--model m] [--effort e] [--repository path] [--base branch] [--no-worktree]
  message-thread <id> --text t     read-thread <id>      list-threads
  stop-thread <id>                 resolve-thread <id>   reopen-thread <id>
  suggest-thread --title t --task t                 deliver <path>
  watch-pull-request <id> [--off]
  add-repository <path or name> [--thread id]      a worktree of another repository, for that thread only
  recommend-setup --kind repository|schedule|instructions [--path p] [--name n] [--when w] [--text t] [--why w]
  update-project [--goal g] [--instructions i] [--add-repository p] [--remove-repository p]
  remember --title t --text t      recall [query]        forget <note>
  schedule --name n --when "every weekday at 9am" --text t     (off until you turn it on)

An agent adds --session provider:id; a person adds --project id-or-name.
"-" as a value reads it from stdin.
`
class UsageError extends Error {}
async function readStdin(): Promise<string> {
  let value = ''
  for await (const chunk of process.stdin) value += String(chunk)
  return value
}

async function main(argv: string[]): Promise<number> {
  const words: string[] = [],
    flags = new Map<string, string[]>()
  let stdin: string | null = null
  for (let at = 0; at < argv.length; at++) {
    const item = argv[at]!
    if (!item.startsWith('--')) {
      words.push(item)
      continue
    }
    const equals = item.indexOf('='),
      name = item.slice(2, equals < 0 ? undefined : equals)
    if (['help', 'yes', 'no-worktree', 'json', 'explore', 'off'].includes(name)) {
      flags.set(name, ['true'])
      continue
    }
    let value = equals < 0 ? argv[++at] : item.slice(equals + 1)
    if (value === undefined) throw new UsageError(`--${name} needs a value`)
    if (value === '-') value = stdin ??= await readStdin()
    flags.set(name, [...(flags.get(name) ?? []), value])
  }
  const flag = (name: string) => flags.get(name)?.at(-1)
  const out = (value: string) => process.stdout.write(`${value}\n`)
  const [verb, ...rest] = words
  if (!verb || verb === 'help' || flag('help')) {
    out(USAGE)
    return verb || flag('help') ? 0 : 2
  }

  if (verb === 'list') {
    const snapshot = await readProjects()
    if (flag('json')) {
      out(JSON.stringify(snapshot))
      return 0
    }
    for (const project of snapshot.projects) {
      const counts = Object.entries(THREAD_GROUP_LABELS)
        .map(([group, label]) => [Object.values(project.groups).filter((item) => item === group).length, label] as const)
        .filter(([count]) => count)
      out(
        `${project.id}  ${project.name}${project.status === 'active' ? '' : ` (${project.status})`}  ${counts.map(([count, label]) => `${count} ${label.toLowerCase()}`).join(', ') || 'no threads'}`,
      )
    }
    for (const problem of snapshot.problems) process.stderr.write(`${problem}\n`)
    if (!snapshot.projects.length) out('No projects.')
    return 0
  }
  if (verb === 'create') {
    const result = await applyProject({
      type: 'create',
      name: rest.join(' '),
      goal: flag('goal'),
      instructions: flag('instructions'),
      repositories: flags.get('repository') ?? [],
      attach: (flags.get('attach') ?? []).map((item) => path.resolve(item)),
      coordinator: { provider: (flag('provider') ?? 'claude') as never, model: flag('model') },
      ...(flag('explore') ? { explore: true } : {}),
    })
    out(`${result.message}\n${result.project}`)
    return 0
  }
  if (verb === 'answer') {
    const [who = '', response = ''] = rest,
      reply = { allow: 'once', always: 'always', reject: 'reject' }[response] as 'once' | 'always' | 'reject' | undefined
    if (!who || !reply) throw new UsageError('answer needs a thread id or "coordinator", then allow, always or reject')
    const project = await resolveProject(flag('project') ?? ''),
      thread = who === 'coordinator' ? null : findThread(project, who)
    const ask = (thread ?? project.coordinator).turn.asks?.[0]
    if (!ask) throw new Error('It is not asking anything')
    if (ask.questions?.length && reply !== 'reject') throw new Error('It asks a question; answer it in Brumby')
    out(
      (
        await applyProject({
          type: 'answer',
          project: project.id,
          ...(thread ? { thread: thread.id } : {}),
          answer: { ask: ask.id, token: ask.token, response: reply },
        })
      ).message,
    )
    return 0
  }
  if (verb === 'set-setup') {
    if (!flag('project') || rest.length !== 1) throw new UsageError('set-setup needs one quoted command and --project')
    out((await applyProject({ type: 'update', project: flag('project')!, patch: { setupCommand: rest[0] } })).message)
    return 0
  }
  if (verb === 'delete-thread' || verb === 'restart-thread') {
    if (verb === 'delete-thread' && !flag('yes')) throw new UsageError('Deleting a thread cannot be undone. Add --yes to go ahead.')
    out((await applyProject({ type: verb, project: flag('project') ?? '', thread: rest[0] ?? '' })).message)
    return 0
  }
  if (['message', 'explore', 'stop-coordinator', 'restart-coordinator', 'pause', 'resume', 'archive', 'delete'].includes(verb)) {
    const project = flag('project') ?? (verb === 'message' ? undefined : rest[0])
    if (!project) throw new UsageError(`${verb} needs --project`)
    if (verb === 'delete' && !flag('yes')) throw new UsageError("Deleting removes the project's memory and files. Add --yes to go ahead.")
    out(
      (await applyProject(verb === 'message' ? { type: 'message', project, text: flag('text') ?? rest.join(' ') } : { type: verb as 'pause', project }))
        .message,
    )
    return 0
  }
  const tool = verb.replace(/-/g, '_') as ProjectToolName
  if (!PROJECT_TOOLS.includes(tool)) throw new UsageError(`Unknown verb "${verb}"`)
  const session = flag('session'),
    separator = session?.indexOf(':') ?? -1
  if (session && separator < 1) throw new UsageError('--session is provider:id')
  const args: Record<string, unknown> = Object.fromEntries([...flags].map(([name, values]) => [name, values.at(-1)]))
  if (flag('no-worktree')) args.worktree = false
  if (tool.endsWith('_thread')) args.thread ??= rest[0]
  if (tool === 'watch_pull_request') {
    args.thread ??= rest[0]
    if (flag('off')) args.watch = false
  }
  if (tool === 'add_repository') args.repository = rest[0]?.startsWith('.') ? path.resolve(rest[0]) : rest[0]
  if (tool === 'deliver') args.path = path.resolve(rest[0] ?? '')
  if (tool === 'recall') args.query ??= rest.join(' ')
  if (tool === 'forget') args.note ??= rest[0]
  if (tool === 'remember') args.text ??= rest.join(' ')
  out(await runProjectTool(tool, args, { sessionId: session?.slice(separator + 1), project: flag('project') }))
  return 0
}

try {
  process.exitCode = await main(process.argv.slice(2))
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = error instanceof UsageError ? 2 : 1
}
