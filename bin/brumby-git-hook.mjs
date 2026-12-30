#!/usr/bin/env node

// `brumby git-hook` — adds `Agent-Session: <agent>:<id>` to commits made
// from inside an agent's shell, so a commit can be traced back to its session.

import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const GIT_HOOK_VERBS = ['install', 'uninstall', 'stamp']

const SESSION_VARIABLES = [
  ['claude', ['CLAUDE_CODE_SESSION_ID']],
  ['codex', ['CODEX_THREAD_ID', 'CODEX_SESSION_ID']],
  ['opencode', ['OPENCODE_SESSION_ID']],
  ['pi', ['PI_SESSION_ID']],
  ['copilot', ['COPILOT_SESSION_ID']],
]
const MARKER = '# brumby git-hook'

/** The one session this shell belongs to; null when none, or when nested agents make it ambiguous. */
export function sessionFromEnvironment(env) {
  const agent = env.BRUMBY_SESSION_AGENT
  const id = env.BRUMBY_SESSION_ID
  const found =
    agent && id
      ? [[agent, id]]
      : SESSION_VARIABLES.flatMap(([name, variables]) => {
          const value = variables.map((variable) => env[variable]).find(Boolean)
          return value ? [[name, value]] : []
        })
  if (found.length !== 1) return found.length ? { ambiguous: found.map(([name]) => name) } : null
  const [name, value] = found[0]
  return /^[a-z0-9][a-z0-9-]{0,31}$/.test(name) && /^[A-Za-z0-9._-]{1,128}$/.test(value) ? { trailer: `Agent-Session: ${name}:${value}` } : null
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

function stamp(file) {
  const session = sessionFromEnvironment(process.env)
  if (!session) return
  if (session.ambiguous) {
    console.error(`brumby: not tagging the commit, ${session.ambiguous.join(' and ')} sessions are both set`)
    return
  }
  // A message that is only comments stays empty, so git still rejects it.
  const body = readFileSync(file, 'utf8').split('# ------------------------ >8 ------------------------')[0]
  if (!body.split('\n').some((line) => line.trim() && !line.startsWith('#') && !line.startsWith('Signed-off-by:'))) return
  git('interpret-trailers', '--in-place', '--if-exists', 'addIfDifferent', '--trailer', session.trailer, file)
}

const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`

function hookFile() {
  const directory = path.resolve(git('rev-parse', '--git-path', 'hooks'))
  return path.join(directory, 'commit-msg')
}

function install() {
  const file = hookFile()
  const self = fileURLToPath(import.meta.url)
  // The hook never fails a commit.
  const content = `#!/bin/sh\n${MARKER}\n${quote(process.execPath)} ${quote(self)} stamp "$1" || :\n`
  if (existsSync(file) && !readFileSync(file, 'utf8').includes(MARKER)) {
    console.error(`${file} already exists. Add this as its last line:\n\n  ${quote(process.execPath)} ${quote(self)} stamp "$1" || :`)
    return 1
  }
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
  chmodSync(file, 0o755)
  console.log(`Installed ${file}`)
  return 0
}

export function runGitHookCli(argv) {
  const [verb, file] = argv
  if (verb === 'stamp' && file) {
    stamp(file)
    return 0
  }
  if (verb === 'install') return install()
  if (verb === 'uninstall') {
    const hook = hookFile()
    if (existsSync(hook) && readFileSync(hook, 'utf8').includes(MARKER)) {
      rmSync(hook)
      console.log(`Removed ${hook}`)
    }
    return 0
  }
  console.log('Usage: brumby git-hook install|uninstall\n\nTags commits made from an agent session with an Agent-Session trailer.')
  return verb ? 2 : 0
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = runGitHookCli(process.argv.slice(2))
