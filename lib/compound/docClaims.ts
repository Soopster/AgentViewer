// A port of Compound Engineering's validate-doc-claims.py (MIT): mechanical grounding checks on a
// written learning's body against the git tree. Flags are for the agent to adjudicate. Node only.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'

const COMMIT_WORDS = new Set(
  'commit commits committed committing revision revisions rev revs revert reverts reverted cherry-pick cherry-picked rebase rebased bisect bisected'.split(' '),
)
const CITATION_VERBS = new Set(
  'fixed fix fixes landed lands land introduced introduces introduce shipped ships ship merged merges merge resolved resolves resolve reverted reverts broke breaks broken caused causes regressed added adds removed removes released releases'.split(
    ' ',
  ),
)
const CITATION_PREPS = new Set(['in', 'by', 'at', 'with'])
const REPO_PIN = /(?<![\w./@-])[\w.-]+\/[\w.-]+@$/
const SCAFFOLD = [/\bLearnings?\s+#?\d/, /\{\{[^}\n]*\}\}/]
const LINE_REF = /:(\d+)(?:-(\d+))?$/

const git = (args: string[], cwd: string): { ok: boolean; out: string } => {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 30_000 })
  return { ok: result.status === 0, out: (result.stdout ?? '').trim() }
}
const real = (file: string): string => {
  try {
    return realpathSync(file)
  } catch {
    const parent = path.dirname(file)
    return parent === file ? file : path.join(real(parent), path.basename(file))
  }
}
const splitBody = (source: string): { body: string; start: number } => {
  const lines = source.split('\n')
  if (lines[0]?.trimEnd() === '---') {
    const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---')
    if (end > 0) return { body: lines.slice(end + 1).join('\n'), start: end + 2 }
  }
  return { body: source, start: 1 }
}
const isCandidate = (token: string, known: boolean) =>
  !/\s/.test(token) &&
  (known || token.includes('/')) &&
  !token.includes('://') &&
  !/^(http|#|\/|~|origin\/|upstream\/|refs\/)/.test(token) &&
  !/[<>{}*$]/.test(token) &&
  !['path/to', '...', '…'].some((part) => token.includes(part))
const isPathShaped = (token: string, base: string) => {
  const segments = token.split('/')
  if (/\.[A-Za-z0-9]{1,8}$/.test(segments.at(-1)!) || token.endsWith('/')) return true
  try {
    return statSync(path.join(base, segments[0]!)).isDirectory()
  } catch {
    return false
  }
}
function maskCode(lines: string[]): string[] {
  let fence: string | null = null
  return lines.map((line) => {
    const mark = line.match(/^\s*(`{3,}|~{3,})(.*)$/)
    const blank = ' '.repeat(line.length)
    if (fence === null && mark) {
      fence = mark[1]!
      return blank
    }
    if (fence !== null) {
      if (mark && mark[1]![0] === fence[0] && mark[1]!.length >= fence.length && !mark[2]!.trim()) fence = null
      return blank
    }
    return line.replace(/`([^`\n]+)`/g, (span) => ' '.repeat(span.length))
  })
}
function citesCommit(prefix: string): boolean {
  if (REPO_PIN.test(prefix)) return true
  const unflagged = prefix
    .split(/\s+/)
    .filter((word) => word && !word.startsWith('-'))
    .join(' ')
  const words = (unflagged.match(/[A-Za-z][A-Za-z0-9-]*/g) ?? []).slice(-3).map((word) => word.toLowerCase())
  return words.some((word) => COMMIT_WORDS.has(word)) || (words.length >= 2 && CITATION_PREPS.has(words.at(-1)!) && CITATION_VERBS.has(words.at(-2)!))
}
const trimToken = (token: string) => token.trim().replace(/[.,;]+$/, '')
const countLines = (file: string): number | null => {
  try {
    const data = readFileSync(file)
    let count = 0
    for (const byte of data) if (byte === 10) count++
    return count + (data.length && data.at(-1) !== 10 ? 1 : 0)
  } catch {
    return null
  }
}

export function validateDocClaims(docPath: string, cwd = process.cwd()): { code: number; output: string } {
  const text = readFileSync(docPath, 'utf8')
  const docDir = path.dirname(path.resolve(cwd, docPath))
  const { body, start } = splitBody(text)
  const lines = body.split('\n')
  const where = (needle: string) => {
    const index = lines.findIndex((line) => line.includes(needle))
    return index < 0 ? '' : ` (line ${start + index})`
  }
  const infos: string[] = [],
    notes: string[] = [],
    flags: string[] = []
  const top = git(['rev-parse', '--show-toplevel'], docDir)
  const inGit = top.ok && Boolean(top.out)
  const repo = top.out
  let upstream: string | null = null
  if (inGit) {
    const head = git(['rev-parse', '--abbrev-ref', 'origin/HEAD'], repo)
    upstream =
      head.ok && head.out ? head.out : (['origin/main', 'origin/master'].find((ref) => git(['rev-parse', '--verify', '--quiet', ref], repo).ok) ?? null)
    if (upstream) {
      const behind = git(['rev-list', '--count', `HEAD..${upstream}`], repo)
      if (behind.ok && Number(behind.out) > 0)
        infos.push(
          `INFO: worktree is ${behind.out} commits behind ${upstream} — verify merge-state claims against remote truth (gh pr view), not this checkout`,
        )
    } else infos.push('INFO: no upstream default branch found — path/SHA classification limited to HEAD')
  } else infos.push('INFO: not a git repository — path and SHA classification skipped (scaffold and link checks still apply)')
  const has = (ref: string, file: string) => inGit && git(['cat-file', '-e', `${ref}:${file}`], repo).ok

  let paths = 0,
    shas = 0,
    links = 0
  const seen = new Set<string>(),
    seenRefs = new Set<string>(),
    totals = new Map<string, number | null>()
  const base = inGit ? repo : cwd
  for (const match of body.matchAll(/`([^`\n]+)`/g)) {
    const raw = match[1]!
    let token = trimToken(raw).replace(LINE_REF, '')
    if (token.startsWith('./')) token = token.slice(2)
    let rewritten = false
    if (inGit && path.isAbsolute(token)) {
      const relative = path.relative(real(base), real(token))
      if (relative !== '..' && !relative.startsWith(`..${path.sep}`)) {
        token = relative.split(path.sep).join('/')
        rewritten = true
      }
    }
    if (!isCandidate(token, rewritten)) continue
    let check = token
    if (token.startsWith('../') || token.includes('/../')) {
      if (!inGit) continue
      check = path.relative(real(base), real(path.resolve(docDir, token)))
      if (check.startsWith('..')) continue
    }
    const full = path.join(base, check)
    const ref = trimToken(raw).match(LINE_REF)
    const end = ref ? Number(ref[2] ?? ref[1]) : null
    if (end !== null && !seenRefs.has(`${check}\0${end}`)) {
      seenRefs.add(`${check}\0${end}`)
      if (!totals.has(full)) totals.set(full, countLines(full))
      const total = totals.get(full)
      if (total != null && end > total)
        flags.push(
          `FLAG line \`${raw.trim()}\`${where(raw)} — ${check} has ${total} line${total === 1 ? '' : 's'}, so line ${end} is past its end: a stale or memory-drafted line number. Cite the function, class, or config key instead, or annotate it as a pre-fix state.`,
        )
    }
    if (seen.has(check)) continue
    seen.add(check)
    if (existsSync(full)) {
      paths++
      continue
    }
    const atHead = has('HEAD', check),
      atUpstream = upstream ? has(upstream, check) : false
    if (!(atHead || atUpstream) && !isPathShaped(check, base)) continue
    paths++
    flags.push(
      atHead
        ? `FLAG path \`${token}\`${where(raw)} — tracked at HEAD but missing from the working tree: deleted or uncommitted removal? Annotate as historical (e.g. removed by this fix) or restore it.`
        : atUpstream
          ? `FLAG path \`${token}\`${where(raw)} — not in working tree but exists at ${upstream}: stale checkout? Annotate or verify against upstream.`
          : `FLAG path \`${token}\`${where(raw)} — not found under ${base}${upstream ? ` or ${upstream}` : ''}. Only that location was searched; check other repos or stores before treating the citation as wrong. Fix the citation, or annotate it as historical (e.g. removed by this fix).`,
    )
  }

  if (inGit) {
    const found = new Map<string, { line: number; cited: boolean }>()
    for (const match of body.matchAll(/\b[0-9a-f]{7,40}\b/g)) {
      const sha = match[0]
      if (!/\d/.test(sha) || !/[a-f]/.test(sha)) continue
      const cited = citesCommit(body.slice(body.lastIndexOf('\n', match.index - 1) + 1, match.index))
      const line = start + body.slice(0, match.index).split('\n').length - 1
      const previous = found.get(sha)
      if (!previous) found.set(sha, { line, cited })
      else if (cited && !previous.cited) Object.assign(previous, { line, cited: true })
    }
    for (const [sha, { line, cited }] of found) {
      const at = ` (line ${line})`
      if (!git(['cat-file', '-e', `${sha}^{commit}`], repo).ok) {
        if (!cited) {
          notes.push(
            `NOTE sha ${sha}${at} — an unresolved hex identifier with no commit reference around it. This script cannot tell a session id or content hash from a commit; verify it if it was meant as one.`,
          )
          continue
        }
        shas++
        flags.push(`FLAG sha ${sha}${at} — does not resolve to a commit in this repository. Replace with the PR number, or drop it.`)
        continue
      }
      shas++
      const inHead = git(['merge-base', '--is-ancestor', sha, 'HEAD'], repo).ok
      const inUp = upstream !== null && git(['merge-base', '--is-ancestor', sha, upstream], repo).ok
      if (inHead && (inUp || upstream === null)) continue
      flags.push(
        inHead
          ? `FLAG sha ${sha}${at} — reachable from HEAD but not ${upstream}: local-only commit whose SHA may be rewritten on merge (rebase/squash). Prefer citing the PR number.`
          : inUp
            ? `FLAG sha ${sha}${at} — not reachable from HEAD but reachable from ${upstream}: this checkout predates the merge. Add a temporal qualifier or verify the claim via gh.`
            : `FLAG sha ${sha}${at} — exists but unreachable from HEAD${upstream ? ` or ${upstream}` : ''}: likely a rebased-away commit. Prefer citing the PR number.`,
      )
    }
  }

  const seenLinks = new Set<string>()
  for (const match of body.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const target = match[1]!
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) continue
    const bare = target.split('#')[0]!
    if (!bare || seenLinks.has(bare)) continue
    seenLinks.add(bare)
    links++
    if (!existsSync(path.join(docDir, bare)))
      flags.push(`FLAG link (${target})${where(target)} — relative target does not resolve from the doc's location. Fix the path.`)
  }
  maskCode(lines).forEach((line, index) => {
    for (const pattern of SCAFFOLD) {
      const match = line.match(pattern)
      if (match)
        flags.push(`FLAG scaffold "${match[0]}" (line ${start + index}) — drafting-context reference leaked into the doc. Rewrite it as a real path or link.`)
    }
  })
  const summary = `checked ${paths} paths, ${shas} SHAs, ${links} links; ${flags.length} flags${notes.length ? `, ${notes.length} notes` : ''}`
  const output = [...infos, ...notes, ...flags, summary, ...(flags.length ? [] : [`OK: ${docPath}`])].join('\n')
  return { code: flags.length ? 1 : 0, output }
}
