// Runs the smokes a clean machine can run, several at once: `bun run smokes` for the quick ones, `bun run smokes:slow` for the rest.
//
// Every *Smoke file is found by its name and is quick unless scripts/smokes.json says otherwise, so a new one is run without being listed.
//   --browser       those that open the web app in Chrome, on a server started for them (`bun run smokes:browser`, after `bun run build`)
//   --changed       those that import what is not committed yet, nearest first (`bun run smokes:changed`); `--since main` for a branch
//   --nearest 40    with --changed, how many of them
//   --shard 2/3     one part of the bundle, for a job of its own
//   --jobs 4        how many at once
//   --list          only say which
//   <text>          only those with this in their path
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { availableParallelism, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { killProcessTree } from '../lib/processTree.mjs'
import { changedFiles, smokesReaching } from './smokeImports'

/** `slow`: over ten seconds. `alone`: disturbed by others beside it. `browser`: need Chrome, most of them the built web app too. `elsewhere`: not run here, by the reason. */
type Bundles = { slow: string[]; alone: string[]; browser: string[]; elsewhere: Record<string, string[]> }
type Result = { file: string; seconds: number; failure?: string; output: string }

const root = fileURLToPath(new URL('..', import.meta.url))
const bundles = JSON.parse(readFileSync(path.join(root, 'scripts/smokes.json'), 'utf8')) as Bundles
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    slow: { type: 'boolean' },
    browser: { type: 'boolean' },
    changed: { type: 'boolean' },
    since: { type: 'string' },
    nearest: { type: 'string', default: '40' },
    list: { type: 'boolean' },
    shard: { type: 'string', default: '1/1' },
    jobs: { type: 'string' },
  },
})
const LIMIT_SECONDS = values.slow ? 240 : values.browser ? 120 : 60
const jobs = Math.max(1, Number(values.jobs) || Math.min(6, Math.ceil(availableParallelism() / 2)))
const [shard, shards] = values.shard.split('/').map(Number)
if (!(shard >= 1 && shard <= shards)) throw new Error('--shard is written 1/3')

const named = new Set([...bundles.slow, ...bundles.alone, ...bundles.browser, ...Object.values(bundles.elsewhere).flat()])
const gone = [...named].filter((file) => !existsSync(path.join(root, file)))
if (gone.length) throw new Error(`scripts/smokes.json names files that do not exist: ${gone.join(', ')}`)

const elsewhere = new Set(Object.values(bundles.elsewhere).flat())
const slow = new Set(bundles.slow)
const browser = new Set(bundles.browser)
const alone = new Set(bundles.alone)
const here = globSync('{scripts,tui,lib,plugins}/**/*Smoke.{ts,tsx,mjs}', { cwd: root })
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => !file.includes('node_modules/') && !elsewhere.has(file))
  .filter((file) => !positionals.length || positionals.some((text) => file.includes(text)))
  .sort()
const inBundle = (file: string) => slow.has(file) === Boolean(values.slow) && browser.has(file) === Boolean(values.browser)

function reached(): string[] {
  const changed = changedFiles(root, values.since)
  const all = smokesReaching(root, here, changed).map(({ file }) => file)
  const nearest = all.filter(inBundle).slice(0, Math.max(1, Number(values.nearest) || 40))
  console.log(`${changed.length} changed files reach ${all.length} smokes. Running the nearest ${nearest.length}`)
  if (!values.slow && !values.browser)
    for (const [name, bundle] of Object.entries({ slow, browser })) {
      const left = all.filter((file) => bundle.has(file)).slice(0, 5)
      if (left.length) console.log(`Nearest ${name} ones, not run: bun scripts/smokes.ts --${name} ${left.join(' ')}`)
    }
  return nearest
}
const chosen = values.changed || values.since ? reached() : here.filter(inBundle).filter((_, index) => index % shards === shard - 1)
if (!chosen.length) {
  console.log('No smoke matches')
  process.exit(values.changed || values.since ? 0 : 1)
}

/** A few are written for `bun test`, which other programs may not call `test` outside of. */
const forBunTest = (file: string) => /^(test|describe|it)\(/m.test(readFileSync(path.join(root, file), 'utf8'))

/** The built web app with nothing of yours in it, on a port of its own, and what tells the smokes where it is. */
async function startWeb(): Promise<{ env: Record<string, string>; stop: () => void }> {
  if (!existsSync(path.join(root, '.next/BUILD_ID'))) throw new Error('The browser smokes open the built web app. Run `bun run build` first')
  const home = mkdtempSync(path.join(tmpdir(), 'brumby-browser-smokes-'))
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address() as AddressInfo
  probe.close()
  const child = spawn(process.execPath, [path.join(root, 'bin/brumby.mjs'), 'web', '--production', '--port', String(port)], {
    cwd: home,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), PORT: String(port) },
    stdio: 'ignore',
    detached: process.platform !== 'win32',
  })
  const stop = () => {
    killProcessTree(child, 'SIGKILL')
    rmSync(home, { recursive: true, force: true })
  }
  const origin = `http://127.0.0.1:${port}`
  for (const until = Date.now() + 30_000; ;) {
    if (
      await fetch(origin)
        .then((answer) => answer.ok)
        .catch(() => false)
    )
      break
    if (Date.now() > until || child.exitCode !== null) {
      stop()
      throw new Error('The web app did not start')
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  const chrome =
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find(existsSync)
  return {
    stop,
    env: { WEB_COMPOSER_ORIGIN: origin, COORD_SMOKE_ORIGIN: origin, BRUMBY_SMOKE_URL: origin, ...(chrome ? { PLAYWRIGHT_CHROMIUM_EXECUTABLE: chrome } : {}) },
  }
}
const web = values.browser && !values.list ? await startWeb() : undefined

function run(file: string): Promise<Result> {
  const start = performance.now()
  return new Promise((resolve) => {
    let output = ''
    let late = false
    const child = spawn(process.execPath, forBunTest(file) ? ['test', `./${file}`] : [file], {
      cwd: root,
      env: { ...process.env, ...web?.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    })
    const keep = (chunk: Buffer) => (output = (output + chunk).slice(-20_000))
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    const timer = setTimeout(() => {
      late = true
      killProcessTree(child, 'SIGKILL')
    }, LIMIT_SECONDS * 1000)
    const done = (failure?: string) => {
      clearTimeout(timer)
      // What a smoke started and left would slow the ones after it.
      killProcessTree(child, 'SIGKILL')
      resolve({ file, seconds: (performance.now() - start) / 1000, failure, output })
    }
    child.once('error', (error) => done(error.message))
    child.once('exit', (code, signal) => done(late ? `no answer in ${LIMIT_SECONDS}s` : code === 0 ? undefined : `ended with ${code ?? signal}`))
  })
}

if (values.list) {
  console.log(chosen.join('\n'))
} else {
  const started = performance.now()
  const results: Result[] = []
  const report = (result: Result) => {
    results.push(result)
    console.log(`${result.failure ? 'FAIL' : 'ok  '} ${result.seconds.toFixed(1).padStart(5)}s  ${result.file}${result.failure ? `: ${result.failure}` : ''}`)
  }
  const together = chosen.filter((file) => !alone.has(file))
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      for (let file = together.shift(); file; file = together.shift()) report(await run(file))
    }),
  )
  for (const file of chosen.filter((file) => alone.has(file))) report(await run(file))

  web?.stop()
  const failed = results.filter((result) => result.failure)
  for (const { file, failure, output } of failed) console.log(`\n──── ${file}: ${failure}\n${output.trimEnd()}`)
  console.log(`\n${results.length - failed.length} of ${results.length} passed in ${((performance.now() - started) / 1000).toFixed(0)}s, ${jobs} at once`)
  const longest = results.filter((result) => !values.slow && !values.browser && result.seconds > 20)
  if (longest.length) console.log(`Slow for this bundle, move to "slow" in scripts/smokes.json: ${longest.map((result) => result.file).join(', ')}`)
  if (failed.length)
    console.log(
      `Again, only these: bun scripts/smokes.ts ${values.slow ? '--slow ' : values.browser ? '--browser ' : ''}${failed.map((result) => result.file).join(' ')}`,
    )
  process.exit(failed.length ? 1 : 0)
}
