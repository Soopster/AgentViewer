// `brumby why <file>[:line|:from-to]` and `why --commit <sha>`: the
// sessions and prompts behind code, from the provenance index and git.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { blameFileProvenance } from '../lib/provenance'

const HELP = `Usage: brumby why <file>[:line | :from-to] [--json]
       brumby why --commit <sha> [--json]`

const args = process.argv.slice(2)
const json = args.includes('--json')
const cwd = process.env.BRUMBY_CALLER_CWD || process.cwd()

async function forFile(target: string) {
  const range = /^(.*?):(\d+)(?:-(\d+))?$/.exec(target)
  const file = range ? range[1] : target
  const from = range ? Number(range[2]) : 1
  const result = await blameFileProvenance({ file, cwd })
  const to = range ? Number(range[3] ?? range[2]) : result.totalLines
  const owners = new Map<string, { provider: string; sessionId: string; title: string | null; prompt: string | null; at: number | null; lines: number }>()
  let attributed = 0
  for (const segment of result.segments) {
    const lines = Math.min(segment.end + 1, to) - Math.max(segment.start + 1, from) + 1
    if (lines <= 0) continue
    attributed += lines
    const { edit } = segment
    const key = `${edit.sessionKey}:${edit.messageUuid}`
    const own = owners.get(key) ?? {
      provider: edit.provider,
      sessionId: edit.sessionId,
      title: edit.sessionTitle,
      prompt: edit.prompt,
      at: edit.timestampMs,
      lines: 0,
    }
    own.lines += lines
    owners.set(key, own)
  }
  const commits = result.commitSegments.filter((segment) => segment.start + 1 <= to && segment.end + 1 >= from)
  const sessions = [...owners.values()].sort((a, b) => b.lines - a.lines)
  return {
    file: result.relPath ?? result.file,
    from,
    to,
    attributed,
    sessions,
    commits: [...new Map(commits.map((entry) => [entry.sha, { sha: entry.sha.slice(0, 10), summary: entry.summary, author: entry.author }])).values()],
  }
}

function forCommit(sha: string) {
  if (!/^[0-9a-f]{4,64}$/i.test(sha)) throw new Error('--commit takes a commit SHA')
  const body = execFileSync('git', ['-C', cwd, 'log', '-1', '--format=%H%n%s%n%(trailers:key=Agent-Session,valueonly)', sha, '--'], { encoding: 'utf8' }).split(
    '\n',
  )
  return {
    sha: body[0],
    summary: body[1],
    sessions: body
      .slice(2)
      .filter(Boolean)
      .map((value) => {
        const at = value.indexOf(':')
        return { provider: value.slice(0, at), sessionId: value.slice(at + 1) }
      }),
  }
}

async function main() {
  const commit = args.indexOf('--commit')
  const target = args.find((arg, index) => !arg.startsWith('--') && (commit < 0 || index !== commit + 1))
  if (args.includes('--help') || (commit < 0 && !target)) {
    console.log(HELP)
    return
  }
  if (commit >= 0) {
    const found = forCommit(args[commit + 1] ?? '')
    if (json) console.log(JSON.stringify(found))
    else
      console.log(
        [
          `${found.sha.slice(0, 10)} ${found.summary}`,
          ...(found.sessions.length
            ? found.sessions.map((s) => `  brumby session read ${s.sessionId} --provider ${s.provider}`)
            : ['  No Agent-Session trailer (see brumby git-hook install).']),
        ].join('\n'),
      )
    return
  }
  const found = await forFile(target!)
  if (json) {
    console.log(JSON.stringify(found))
    return
  }
  console.log(`${path.basename(found.file)} lines ${found.from}-${found.to}: ${found.attributed} written by agents`)
  for (const session of found.sessions.slice(0, 20)) {
    console.log(
      `\n${session.lines} lines · ${session.provider} · ${session.title ?? session.sessionId}${session.at ? ` · ${new Date(session.at).toISOString().slice(0, 10)}` : ''}`,
    )
    if (session.prompt) console.log(`  "${session.prompt.replace(/\s+/g, ' ').slice(0, 200)}"`)
    console.log(`  brumby session read ${session.sessionId} --provider ${session.provider}`)
  }
  for (const entry of found.commits.slice(0, 10)) console.log(`\ncommit ${entry.sha} ${entry.summary} (${entry.author})`)
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  },
)
