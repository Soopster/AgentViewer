// Real agents: a coordinator starts a Claude and a Codex thread, both report back, and it sums up.
// Uses a little model usage. `npm run projects:live [claude|codex]`
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'

const lead = (process.argv[2] ?? 'claude') as 'claude' | 'codex'
const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'projects-live-')))
// Under the home directory, where the real one is: a Codex sandbox may write to a temporary directory.
const projects = (process.env.BRUMBY_PROJECTS_DIR = path.join(homedir(), '.brumby', `projects-live-${process.pid}`))
process.once('exit', () => rmSync(projects, { recursive: true, force: true }))
process.env.BRUMBY_BIN ??= path.resolve('bin/brumby.mjs')
const repo = path.join(base, 'repo')
mkdirSync(repo)
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
git(repo, 'init', '-qb', 'main')
git(repo, 'config', 'user.email', 'live@example.com')
git(repo, 'config', 'user.name', 'live')
writeFileSync(path.join(repo, 'README.md'), '# demo\n')
git(repo, 'add', '.')
git(repo, 'commit', '-qm', 'first')
const { applyProject, projectView } = await import('../lib/projects/service')
const { readProject } = await import('../lib/projects/store')
const { ensureProjectHost } = await import('../lib/projects/host')
const { project: id } = await applyProject({ type: 'create', name: `Live ${lead}`, repositories: [repo], coordinator: { provider: lead } })
await applyProject({ type: 'update', project: id!, patch: { threadDefaults: { provider: 'claude', permissionMode: 'acceptEdits' } } })
ensureProjectHost()
const started = Date.now()
await applyProject({
  type: 'message',
  project: id!,
  text: 'Start exactly two threads now. One with provider claude titled "Alpha": create alpha.txt containing the word alpha and do not commit. One with provider codex titled "Beta": create beta.txt containing the word beta and do not commit. When both have reported, tell me in one sentence that both are finished.',
})
let last = ''
for (;;) {
  await new Promise((resolve) => setTimeout(resolve, 1_000))
  const project = (await readProject(id!))!
  const view = projectView(project)
  const line = JSON.stringify({
    lead: project.coordinator.turn.state,
    asks: project.coordinator.turn.needsInput,
    error: project.coordinator.turn.error,
    reply: project.coordinator.lastReply?.slice(0, 200),
    wakes: project.autoWakes,
    reports: project.reports.length,
    threads: project.threads.map(
      (thread) =>
        `${thread.title}/${thread.agent.provider}:${view.groups[thread.id]}${thread.turn.needsInput ? '(asks)' : ''}${thread.turn.error ? ` ${thread.turn.error}` : ''}`,
    ),
  })
  if (line !== last) console.log(`${Math.round((Date.now() - started) / 1000)}s`, line)
  last = line
  if (
    project.threads.length === 2 &&
    project.threads.every((thread) => thread.turn.state === 'done') &&
    !project.reports.length &&
    project.coordinator.turn.state === 'done' &&
    project.autoWakes
  ) {
    assert.deepEqual(project.threads.map((thread) => thread.agent.provider).sort(), ['claude', 'codex'])
    for (const thread of project.threads) assert.match(git(thread.cwd, 'status', '--short', '-uall'), /(alpha|beta)\.txt/)
    assert.equal(git(repo, 'status', '--short'), '', 'the main checkout is untouched')
    console.log(`projects live (${lead}) passed`)
    process.exit(0)
  }
  if (Date.now() - started > 400_000) {
    console.error('timed out', JSON.stringify(project, null, 1).slice(0, 4000))
    process.exit(1)
  }
}
