// A port of Compound Engineering's review-scope.py (MIT): fail-closed, deterministic facts about the
// diff for ce-code-review's depth gate. Compound Packs are not resolved here. Node only.
import { spawnSync } from 'node:child_process'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'

const CODE = new Set([
  '.rb',
  '.py',
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.ts',
  '.tsx',
  '.go',
  '.rs',
  '.java',
  '.swift',
  '.kt',
  '.c',
  '.cc',
  '.cpp',
  '.cs',
  '.php',
  '.ex',
  '.exs',
  '.scala',
  '.sh',
  '.bash',
  '.zsh',
  '.fish',
  '.ps1',
  '.pl',
  '.pm',
  '.lua',
  '.dart',
  '.vue',
  '.svelte',
])
const SIGNALS = {
  migrations: /db\/migrate\/|schema\.(rb|sql)|\/migrations?\/|alembic|flyway|liquibase/i,
  frontend: /\.(tsx|jsx|vue|svelte|css|scss|html|erb|haml)$|\/components?\/|stimulus|turbo/i,
  api: /\/(routes?|controllers?|api|serializers?|graphql)\/|\.proto$|openapi|swagger/i,
}
const SILENT_PASS = { ci: /(^|\/)\.github\/workflows\/|(^|\/)\.gitlab-ci\.yml$|(^|\/)\.gitlab-ci\/|(^|\/)Jenkinsfile$|(^|\/)\.circleci\/|(^|\/)\.buildkite\//i }
const FULL_EXEC_LINE_MIN = 200
const TEST = /(^|\/)(tests?|spec|__tests__)\/|(^|\/)[^/]+[._-](test|spec)\.[^/]+$|(^|\/)(test_[^/]+|conftest)\.[^/]+$/i
const TEST_CLASS = /(^|\/)[^/]+(Test|Tests|Spec)\.(java|kt|scala|swift|cs)$/
const isTest = (file: string) => TEST.test(file) || TEST_CLASS.test(file)
const AGENT_SURFACE =
  /(^|\/)(skills?|agents?|prompts?|tools?|mcp|commands?)(\/|$)|SKILL\.md$|(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$|\.cursor\/|\.codex-plugin\/|\.claude-plugin\//i

function numstatPath(name: string): string {
  if (!name.includes(' => ')) return name
  if (name.includes('{') && name.includes('}')) {
    const [prefix, rest] = [name.slice(0, name.indexOf('{')), name.slice(name.indexOf('{') + 1)]
    const [inner, suffix] = [rest.slice(0, rest.indexOf('}')), rest.slice(rest.indexOf('}') + 1)]
    return `${prefix}${inner.slice(inner.indexOf(' => ') + 4)}${suffix}`.replace(/\/{2,}/g, '/')
  }
  return name.slice(name.indexOf(' => ') + 4)
}
const matching = (files: string[], patterns: Record<string, RegExp>) =>
  Object.entries(patterns)
    .filter(([, pattern]) => files.some((file) => pattern.test(file)))
    .map(([name]) => name)

export function reviewScope(options: { base: string; head?: string; docsRoot?: string }, cwd = process.cwd()): Record<string, unknown> {
  const git = (...args: string[]) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    return { ok: result.status === 0, out: result.stdout ?? '' }
  }
  const top = git('rev-parse', '--show-toplevel')
  const repo = realpathSync(top.ok && top.out.trim() ? top.out.trim() : cwd)
  const docs = !options.docsRoot || /[<>]/.test(options.docsRoot) ? 'docs' : options.docsRoot
  const corpus = (() => {
    if (path.isAbsolute(docs)) return false
    try {
      const candidate = realpathSync(path.resolve(repo, docs, 'solutions'))
      return candidate.startsWith(`${repo}${path.sep}`) && statSync(candidate).isDirectory()
    } catch {
      return false
    }
  })()
  // A remote scope passes --head, and the local config is not that tree's config.
  const declared =
    options.head !== undefined
      ? null
      : (() => {
          try {
            return /^uses:/m.test(readFileSync(path.join(repo, 'compound.yaml'), 'utf8'))
          } catch {
            return false
          }
        })()
  const facts = { has_learnings_corpus: corpus, declared_packs: declared, pack_roots: 0 }
  const closed = (reason: string) => ({
    status: 'unknown',
    reason,
    exec_lines: null,
    exec_nontest_lines: null,
    unclassified_lines: {},
    changed_lines: null,
    uncounted_files: 1,
    changed_files: [],
    signals: [],
    hard_block_classes: ['unknown-scope'],
    hard_block_full: true,
    silent_pass_classes: [],
    size_band: 'unknown',
    deleted_files: [],
    deleted_exec_nontest_lines: null,
    deleted_band: 'unknown',
    test_files_changed: false,
    agent_surface: false,
    ...facts,
  })
  // A ref that starts with a dash would be read by git as an option.
  const commit = (ref: string) => Boolean(ref) && !ref.startsWith('-') && git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`).ok
  if (!commit(options.base)) return closed('invalid base endpoint')
  if (options.head !== undefined && !commit(options.head)) return closed('invalid head endpoint')
  let range = [options.base]
  if (options.head) {
    const merge = git('merge-base', '--all', options.base, options.head)
    const candidates = merge.out.split('\n').filter(Boolean)
    if (!merge.ok || candidates.length !== 1) return closed('merge base unavailable or ambiguous')
    range = [candidates[0]!, options.head]
  }
  const numstat = git('-c', 'core.quotePath=false', 'diff', '--numstat', ...range)
  const raw = git('-c', 'core.quotePath=false', 'diff', '--raw', ...range)
  if (!numstat.ok || !raw.ok) return closed('git diff failed')
  const executableModes = new Set<string>(),
    removed = new Set<string>()
  for (const line of raw.out.split('\n')) {
    const tab = line.indexOf('\t')
    if (tab < 0) continue
    const fields = line.slice(0, tab).replace(/^:+/, '').split(' '),
      names = line.slice(tab + 1)
    if (fields.length < 2) continue
    if (fields.at(-1) === 'D') removed.add(names)
    if ((fields[1] === '000000' ? fields[0]! : fields[1]!).endsWith('755')) for (const name of names.split('\t')) executableModes.add(name)
  }
  const files: string[] = [],
    deletedFiles: string[] = []
  const unclassified: Record<string, number> = {}
  let exec = 0,
    nontest = 0,
    changed = 0,
    uncounted = 0,
    deletedExec = 0
  for (const line of numstat.out.split('\n')) {
    const parts = line.split('\t')
    if (parts.length < 3) continue
    const [added, deleted] = [parts[0]!, parts[1]!]
    const name = numstatPath(parts[2]!)
    files.push(name)
    const extension = path.extname(name).toLowerCase()
    const isExec = CODE.has(extension) || executableModes.has(name)
    if (removed.has(name)) {
      deletedFiles.push(name)
      if (/^\d+$/.test(deleted)) {
        changed += Number(deleted)
        if (isExec && !isTest(name)) deletedExec += Number(deleted)
      }
      continue
    }
    if (!/^\d+$/.test(added) || !/^\d+$/.test(deleted)) {
      uncounted++
      continue
    }
    const total = Number(added) + Number(deleted)
    changed += total
    if (isExec) {
      exec += total
      if (!isTest(name)) nontest += total
    } else if (!isTest(name)) unclassified[extension] = (unclassified[extension] ?? 0) + total
  }
  files.sort()
  deletedFiles.sort()
  const blocks = matching(files, { migrations: SIGNALS.migrations })
  if (uncounted) blocks.push('uncounted')
  const band = nontest >= FULL_EXEC_LINE_MIN ? 'large' : 'small'
  return {
    status: 'complete',
    reason: null,
    exec_lines: exec,
    exec_nontest_lines: nontest,
    unclassified_lines: unclassified,
    changed_lines: changed,
    uncounted_files: uncounted,
    changed_files: files,
    signals: matching(files, SIGNALS),
    hard_block_classes: blocks,
    hard_block_full: blocks.length > 0 || band !== 'small',
    silent_pass_classes: matching(files, SILENT_PASS),
    size_band: band,
    deleted_files: deletedFiles,
    deleted_exec_nontest_lines: deletedExec,
    deleted_band: !deletedFiles.length ? 'none' : deletedExec >= FULL_EXEC_LINE_MIN ? 'large' : 'small',
    test_files_changed: files.some(isTest),
    agent_surface: files.some((file) => AGENT_SURFACE.test(file)),
    ...facts,
  }
}
