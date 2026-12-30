// Compiles the production web server ahead of time into one program: half the CPU and three quarters of the memory of
// the same files run by Bun, and ready in a quarter of the time (docs/notes/web.md). The last step of `bun run build`.
//
// Next loads each page's files by path while it runs, which nothing can compile. So they are listed here, and the few
// places in Next that load one look in that list first. The build is no worse off without the program:
// bin/web-program.mjs then runs server.js. It is kept only if it answers as the server must.
import { spawn } from 'node:child_process'
import {
  chmodSync,
  constants,
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
  realpathSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { workingEngineEnv } from '../bin/tui-bundle.mjs'
import { DESKTOP_WEB, WEB_PROGRAM, WEB_PROGRAM_SETTINGS } from '../bin/web-program.mjs'
import { killProcessTree } from '../lib/processTree.mjs'
import { withTuiAllocatorEnv } from '../lib/tuiAllocatorEnv.mjs'

type Loaded = { contents: string; loader: 'js' } | undefined
type Build = {
  onResolve(options: { filter: RegExp }, resolve: (args: { path: string; importer: string }) => { path: string; namespace?: string } | undefined): void
  onLoad(options: { filter: RegExp; namespace?: string }, load: (args: { path: string }) => Loaded): void
}
const bun = (globalThis as unknown as { Bun: { build(options: unknown): Promise<{ success: boolean; logs: unknown[] }> } }).Bun

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const standalone = path.join(root, '.next', 'standalone')
// Compiled from a copy that is then gone: the program does not start a helper from a file on disk that was also compiled into it.
const work = path.join(root, '.next', 'web-program')
const server = path.join(work, '.next', 'server')
const next = path.join(work, 'node_modules', 'next', 'dist')
const key = (file: string) => path.relative(work, file).split(path.sep).join('/')

/** What is changed in Next's own files: [text, its replacement, how often it occurs]. A Next that differs fails the build of the program, not of the app. */
const CHANGES: Record<string, Array<[string, string, number]>> = {
  'node_modules/next/dist/server/require.js': [['require(/* turbopackIgnore: true */ pagePath)', 'globalThis.__brumbyFile(pagePath)', 1]],
  'node_modules/next/dist/server/lib/module-loader/node-module-loader.js': [[': require(id)', ': globalThis.__brumbyFile(id)', 1]],
  'node_modules/next/dist/server/lib/router-utils/instrumentation-globals.external.js': [
    ['await require(_nodepath.default.join(', 'await globalThis.__brumbyFile(_nodepath.default.join(', 1],
  ],
  // It goes on without the access checks when this file is missing, which is why the finished program is asked for a refusal.
  'node_modules/next/dist/server/next-server.js': [
    [
      "return require((0, _path.join)(/* turbopackIgnore: true */ this.distDir, 'server', 'middleware.js'))",
      "return globalThis.__brumbyFile((0, _path.join)(this.distDir, 'server', 'middleware.js'))",
      1,
    ],
  ],
}

// One for the routes, and one for the pages.
for (const name of ['.next/server/chunks/[turbopack]_runtime.js', '.next/server/chunks/ssr/[turbopack]_runtime.js']) {
  CHANGES[name] = [
    ['= require(resolved);', '= globalThis.__brumbyFile(resolved);', 2],
    ['raw = await import(id);', 'raw = await globalThis.__brumbyPackage(id);', 1],
    // In the program this would be a place inside it.
    ['path.resolve(__filename,', `path.resolve(globalThis.__brumbyRoot, ${JSON.stringify(name)},`, 2],
  ]
}

/** Packages that stay on disk: they hold native code, or start a file of their own. */
const ON_DISK =
  /^(?:sharp|critters|typescript|@opentelemetry\/api|@next\/safe-image-optimization-.*|(?:playwright-core|web-tree-sitter|shiki|@lydell\/node-pty|@anthropic-ai\/.*|@earendil-works\/.*|@microsoft\/.*)(?:-[0-9a-f]+)?(?:\/.*)?)$/

function builtFiles(dir = server): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    return entry.isDirectory() ? builtFiles(file) : entry.name.endsWith('.js') ? [file] : []
  })
}

function entrySource(): string {
  const config = /^const nextConfig = (.*)$/m.exec(readFileSync(path.join(standalone, 'server.js'), 'utf8'))?.[1]
  if (!config) throw new Error("Next's server.js has no config where it was")
  const files = builtFiles().map((file) => `  ${JSON.stringify(key(file))}: () => require(${JSON.stringify(file)}),`)
  return `const path = require('node:path')
const { createRequire } = require('node:module')
const { pathToFileURL } = require('node:url')
// Everything the server starts from its own code is a script, and this program is not what runs those.
const bun = process.env.BRUMBY_BUN || Bun.which('bun')
// The desktop app runs this with the Bun inside its terminal app. Another compiled program must not take that for itself.
delete process.env.BUN_BE_BUN
const dir = path.resolve(process.env.BRUMBY_WEB_ROOT || path.dirname(process.execPath))
if (bun) process.execPath = bun
delete process.env.BRUMBY_BUN
delete process.env.BRUMBY_WEB_ROOT
process.env.NODE_ENV = 'production'
if (process.env.BRUMBY_LAUNCH_DIR) process.env.BRUMBY_ROOT = dir
process.chdir(process.env.BRUMBY_LAUNCH_DIR || dir)
delete process.env.BRUMBY_LAUNCH_DIR
globalThis.__brumbyRoot = dir
// The build's own names for packages are beside its files.
const chunks = path.join(dir, '.next/server/chunks')
const fromDisk = createRequire(path.join(chunks, 'x.js'))
const files = {
${files.join('\n')}
}
globalThis.__brumbyFile = (file) => {
  const name = path.relative(dir, file).split(path.sep).join('/')
  return (files[name] ?? files[name + '.js'] ?? (() => fromDisk(file)))()
}
globalThis.__brumbyRequire = fromDisk
globalThis.__brumbyPackage = async (id) => import(id.startsWith('node:') ? id : await resolvePackage(id))
// As \`import\` would find it: some packages have no entry for \`require\`.
const resolvePackage = async (id) => pathToFileURL(Bun.resolveSync(id, chunks)).href
const config = ${config}
process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(config)
require(${JSON.stringify(path.join(next, 'server', 'next.js'))})
const { startServer } = require(${JSON.stringify(path.join(next, 'server', 'lib', 'start-server.js'))})
const keepAliveTimeout = Number.parseInt(process.env.KEEP_ALIVE_TIMEOUT ?? '', 10)
startServer({
  dir,
  isDev: false,
  config,
  hostname: process.env.HOSTNAME || '0.0.0.0',
  port: Number.parseInt(process.env.PORT ?? '', 10) || 3000,
  allowRetry: false,
  keepAliveTimeout: keepAliveTimeout >= 0 ? keepAliveTimeout : undefined,
}).catch((error) => {
  console.error(error)
  process.exit(1)
})
`
}

const WEB_PLUGIN = {
  name: 'brumby-web',
  setup(build: Build) {
    build.onResolve({ filter: ON_DISK }, ({ path: id }) => ({ path: id, namespace: 'on-disk' }))
    build.onLoad({ filter: /.*/, namespace: 'on-disk' }, ({ path: id }) => ({
      loader: 'js',
      contents: `module.exports = globalThis.__brumbyRequire(${JSON.stringify(id)})`,
    }))
    build.onLoad({ filter: /\.js$/ }, ({ path: file }) => {
      const changes = CHANGES[key(file)]
      const built = file.startsWith(server + path.sep)
      if (!changes && !built) return
      let contents = readFileSync(file, 'utf8')
      if (!changes) {
        // Where a helper's own file is: the helper is another process, so that stays on disk.
        if (!contents.includes('__dirname')) return
        return { contents: contents.replaceAll('__dirname', `(globalThis.__brumbyRoot+${JSON.stringify(`/${path.posix.dirname(key(file))}`)})`), loader: 'js' }
      }
      for (const [from, to, times] of changes) {
        const found = contents.split(from).length - 1
        if (found !== times) throw new Error(`${key(file)} has "${from}" ${found} times, not ${times}: Next has changed`)
        contents = contents.replaceAll(from, to)
      }
      changed.add(key(file))
      return { contents, loader: 'js' }
    })
  },
}
const changed = new Set<string>()

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer().once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number }
      probe.close(() => resolve(port))
    })
  })

/** Starts the program in a folder of links to `files`, as the desktop app does, and asks it what a server that is wrong would get wrong. */
async function check(program: string, settings: Record<string, string>, args: string[] = [], files = standalone): Promise<void> {
  const folder = mkdtempSync(path.join(tmpdir(), 'brumby-web-'))
  for (const name of readdirSync(files)) if (!name.startsWith('.brumby')) symlinkSync(path.join(files, name), path.join(folder, name))
  const launched = realpathSync(mkdtempSync(path.join(tmpdir(), 'brumby-launch-')))
  const port = await freePort()
  let said = ''
  const child = spawn(program, args, {
    cwd: folder,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...withTuiAllocatorEnv(process.env, settings),
      BRUMBY_WEB_ROOT: folder,
      BRUMBY_LAUNCH_DIR: launched,
      BRUMBY_BUN: process.execPath,
      BRUMBY_SCHEDULES: '0',
      BRUMBY_DISABLE_SESSION_INDEX: '1',
      PORT: String(port),
      HOSTNAME: '127.0.0.1',
    },
  })
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => (said += text))
  const ask = async (url: string, options?: RequestInit) => (await fetch(`http://127.0.0.1:${port}${url}`, options)).status
  try {
    const until = Date.now() + 60_000
    // The system checks a new program the first time it runs, which takes seconds: better here than at a launch.
    while (true) {
      if (child.exitCode !== null) throw new Error('it stopped')
      try {
        await ask('/')
        break
      } catch (error) {
        if (Date.now() > until) throw error
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
    const answers: Array<[string, number, number]> = [
      ['the page', await ask('/'), 200],
      ['a request from this machine', await ask('/api/spaces'), 200],
      ['a page of another site', await ask('/api/spaces', { method: 'POST', headers: { origin: 'https://example.com' }, body: '{}' }), 403],
      ['somebody else', await ask('/api/spaces', { headers: { 'x-forwarded-for': '203.0.113.5' } }), 403],
    ]
    // Answered by a helper process, which is started from a file of the build.
    const helped = await fetch(`http://127.0.0.1:${port}/api/sessions/none/provenance?provider=claude`)
    if (!helped.ok) throw new Error(`its helpers do not start: ${await helped.text()}`)
    const { spaces } = (await (await fetch(`http://127.0.0.1:${port}/api/spaces`)).json()) as { spaces: Array<{ cwd: string }> }
    if (spaces[0]?.cwd !== launched) throw new Error(`its data is for ${spaces[0]?.cwd}, not the folder it was started in`)
    for (const [who, got, wanted] of answers) if (got !== wanted) throw new Error(`it answered ${who} with ${got}, not ${wanted}`)
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : error}\n${said.slice(-2000)}`)
  } finally {
    const ended = child.exitCode === null ? new Promise((resolve) => child.once('exit', resolve)) : undefined
    killProcessTree(child, 'SIGKILL')
    await ended
    rmSync(folder, { recursive: true, force: true })
    rmSync(launched, { recursive: true, force: true })
  }
}

type WebSources = { entry: string; folder: string; plugin: typeof WEB_PLUGIN }

/** Compiles with `compile`, which is given the server's entry and what to load its files with. */
async function compileWebSources(compile: (sources: WebSources) => Promise<{ success: boolean; logs: unknown[] }>): Promise<void> {
  rmSync(work, { recursive: true, force: true })
  changed.clear()
  try {
    cpSync(standalone, work, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE })
    const entry = path.join(work, 'entry.cjs')
    writeFileSync(entry, entrySource())
    const result = await compile({ entry, folder: work, plugin: WEB_PLUGIN })
    if (!result.success) throw new Error(result.logs.map(String).join('\n').slice(0, 4000))
    const missed = Object.keys(CHANGES).filter((file) => !changed.has(file))
    if (missed.length) throw new Error(`Next no longer uses ${missed.join(', ')}`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

export async function buildWebProgram(): Promise<boolean> {
  const program = path.join(standalone, WEB_PROGRAM)
  const settingsFile = path.join(standalone, WEB_PROGRAM_SETTINGS)
  rmSync(program, { force: true })
  rmSync(settingsFile, { force: true })
  try {
    const started = performance.now()
    await compileWebSources(({ entry, plugin }) =>
      bun.build({
        entrypoints: [entry],
        target: 'bun',
        // Next's development server, which is not in the standalone build, is asked for but never reached.
        throw: false,
        // A fifth of the file, and it reads no slower. Code sent to a browser has to be text (lib/browser/preview.ts).
        compile: {
          outfile: program,
          aot: true,
          functionSource: false,
          allowCodeFromDisk: true,
          ...(process.platform === 'win32' ? { windows: { title: 'Brumby' } } : {}),
        },
        plugins: [plugin],
      }),
    )
    if (!existsSync(program)) throw new Error('the compiler wrote nothing')
    const settings = workingEngineEnv({ command: process.execPath })
    await check(program, settings)
    chmodSync(program, 0o755)
    writeFileSync(settingsFile, JSON.stringify(settings))
    const seconds = ((performance.now() - started) / 1000).toFixed(0)
    console.log(`Compiled the web server ahead of time: ${(statSync(program).size / 1e6).toFixed(0)}MB in ${seconds}s`)
    return true
  } catch (error) {
    rmSync(program, { force: true })
    rmSync(settingsFile, { force: true })
    console.warn(`The web server was not compiled ahead of time, and runs from its files instead: ${error instanceof Error ? error.message : error}`)
    return false
  }
}

/**
 * For the desktop app: the same program without a Bun of its own (139MB), into `resources`. `runtime` is a program that
 * `bun build --compile` made, which holds a whole one. It has to be the Bun that runs this.
 */
export async function buildDesktopWeb(resources: string, runtime: string): Promise<void> {
  const program = path.join(resources, DESKTOP_WEB)
  await compileWebSources(({ entry, plugin }) =>
    bun.build({
      entrypoints: [entry],
      target: 'bun',
      throw: false,
      // Without the source of each function it is 137MB instead of 192MB. Nothing in the server reads those.
      compile: { outfile: program, aot: true, runtime: false, functionSource: false, aotAllowCodeFromDisk: true },
      plugins: [plugin],
    }),
  )
  const settings = workingEngineEnv({ command: process.execPath })
  await check(runtime, { ...settings, BUN_BE_BUN: '1' }, ['--aot-program-file', program], resources)
  writeFileSync(path.join(resources, WEB_PROGRAM_SETTINGS), JSON.stringify(settings))
}

if (import.meta.main) {
  const built = await buildWebProgram()
  // The build is still good without it; a release or a test can insist.
  process.exit(!built && process.argv.includes('--required') ? 1 : 0)
}
