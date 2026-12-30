// `bun run break <file>...`: would a test notice if this code were wrong? It makes one small mistake at a time, in copies of
// the repository, and runs the nearest quick smokes on each. A mistake that nothing notices is a place to write a test for.
// Without files it takes the lines that are not committed yet.
//   --count 30     how many mistakes, spread over the code
//   --nearest 6    how many smokes may notice each
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, globSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { killProcessTree } from '../lib/processTree.mjs'
import { changedFiles, smokesReaching } from './smokeImports'

const root = fileURLToPath(new URL('..', import.meta.url))
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { count: { type: 'string', default: '30' }, nearest: { type: 'string', default: '6' } },
})
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1e8 })

/** Each is a mistake people make: a limit that is one off, a test the wrong way round, a fallback that is not used. */
const MISTAKES: Array<[RegExp, string]> = [
  [/ === /g, ' !== '],
  [/ !== /g, ' === '],
  [/ && /g, ' || '],
  [/ \|\| /g, ' && '],
  [/ < /g, ' <= '],
  [/ <= /g, ' < '],
  [/ > /g, ' >= '],
  [/ >= /g, ' > '],
  [/ \+ /g, ' - '],
  [/ - /g, ' + '],
  [/\bMath\.min\(/g, 'Math.max('],
  [/\bMath\.max\(/g, 'Math.min('],
  [/\breturn true\b/g, 'return false'],
  [/\breturn false\b/g, 'return true'],
  [/\bif \(!/g, 'if ('],
  [/\bcontinue$/g, ''],
]
type Mistake = { file: string; line: number; at: number; was: string; now: string }

function changedLines(file: string): Set<number> | null {
  if (!git('ls-files', '--', file).trim()) return null
  const lines = new Set<number>()
  for (const [, start, length] of git('diff', '-U0', 'HEAD', '--', file).matchAll(/^@@ \S+ \+(\d+)(?:,(\d+))? @@/gm))
    for (let line = Number(start); line < Number(start) + Number(length ?? 1); line++) lines.add(line)
  return lines
}
function mistakesIn(file: string, only: Set<number> | null): Mistake[] {
  return readFileSync(path.join(root, file), 'utf8')
    .split('\n')
    .flatMap((text, index) => {
      if ((only && !only.has(index + 1)) || /^\s*(?:\/\/|\/?\*|import |export type |type )/.test(text)) return []
      return MISTAKES.flatMap(([was, now]) => [...text.matchAll(was)].map((match) => ({ file, line: index + 1, at: match.index, was: match[0], now })))
    })
}

const isCode = (file: string) => /^(?:app|components|lib|plugins|tui)\/.*\.(?:ts|tsx|mjs)$/.test(file) && !/(?:Smoke|Fixture|Perf|\.d)\.\w+$/.test(file)
const files = positionals.length ? positionals.map((file) => path.relative(root, path.resolve(file)).replaceAll('\\', '/')) : changedFiles(root).filter(isCode)
const all = files.flatMap((file) => mistakesIn(file, positionals.length ? null : changedLines(file)))
const count = Math.min(all.length, Math.max(1, Number(values.count) || 30))
const chosen = Array.from({ length: count }, (_, index) => all[Math.floor((index * all.length) / count)]!)
if (!chosen.length) {
  console.log('No code here to make a mistake in')
  process.exit(0)
}

const { slow, alone, browser, elsewhere } = JSON.parse(readFileSync(path.join(root, 'scripts/smokes.json'), 'utf8')) as Record<string, string[]>
const left = new Set([...slow!, ...alone!, ...browser!, ...Object.values(elsewhere!).flat()])
const quick = globSync('{scripts,tui,lib,plugins}/**/*Smoke.{ts,tsx,mjs}', { cwd: root })
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => !file.includes('node_modules/') && !left.has(file))

const copies = mkdtempSync(path.join(tmpdir(), 'brumby-break-'))
const tracked = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean)
function copy(name: number): string {
  const to = path.join(copies, String(name))
  for (const file of tracked) cpSync(path.join(root, file), path.join(to, file), { force: true, verbatimSymlinks: true })
  symlinkSync(path.join(root, 'node_modules'), path.join(to, 'node_modules'), 'junction')
  return to
}
const passes = (cwd: string, smoke: string) =>
  new Promise<boolean>((resolve) => {
    const bunTest = /^(test|describe|it)\(/m.test(readFileSync(path.join(cwd, smoke), 'utf8'))
    const child = spawn(process.execPath, bunTest ? ['test', `./${smoke}`] : [smoke], { cwd, stdio: 'ignore', detached: process.platform !== 'win32' })
    const timer = setTimeout(() => killProcessTree(child, 'SIGKILL'), 30_000)
    child.once('exit', (code) => {
      clearTimeout(timer)
      killProcessTree(child, 'SIGKILL')
      resolve(code === 0)
    })
  })

try {
  const folders = Array.from({ length: Math.min(4, Math.ceil(availableParallelism() / 3), count) }, (_, index) => copy(index))
  const nearest = new Map(
    files.map((file) => [
      file,
      smokesReaching(root, quick, [file])
        .slice(0, Number(values.nearest) || 6)
        .map((smoke) => smoke.file),
    ]),
  )
  // One that fails without a mistake would notice everything.
  const wanted = [...new Set([...nearest.values()].flat())]
  const good = new Set<string>()
  await Promise.all(
    folders.map(async (cwd) => {
      for (let smoke = wanted.shift(); smoke; smoke = wanted.shift()) if (await passes(cwd, smoke)) good.add(smoke)
    }),
  )
  const missed: Mistake[] = []
  const queue = [...chosen]
  await Promise.all(
    folders.map(async (cwd) => {
      for (let one = queue.shift(); one; one = queue.shift()) {
        const target = path.join(cwd, one.file)
        const text = readFileSync(target, 'utf8')
        const lines = text.split('\n')
        const was = lines[one.line - 1]!
        lines[one.line - 1] = was.slice(0, one.at) + one.now + was.slice(one.at + one.was.length)
        writeFileSync(target, lines.join('\n'))
        let noticed = false
        for (const smoke of nearest.get(one.file)!) if (!noticed && good.has(smoke)) noticed = !(await passes(cwd, smoke))
        writeFileSync(target, text)
        if (!noticed) missed.push(one)
      }
    }),
  )
  console.log(`${count - missed.length} of ${count} mistakes noticed${count < all.length ? `, out of ${all.length} possible ones` : ''}`)
  for (const { file, line, was, now } of missed.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line))
    console.log(
      `  nothing notices ${file}:${line}  ${was.trim()} -> ${now.trim() || '(removed)'}\n    ${readFileSync(path.join(root, file), 'utf8').split('\n')[line - 1]!.trim().slice(0, 150)}`,
    )
} finally {
  rmSync(copies, { recursive: true, force: true })
}
