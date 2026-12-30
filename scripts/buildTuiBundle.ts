// Builds the TUI into plain JavaScript that Bun runs (bin/tui-bundle.mjs decides when).
//
// Run from source, each isolate parses every file of its import graph: over a thousand modules,
// each with its own module record. Bundled, the same code is a few hundred chunks with the unused
// half left out. In a compiled program `process.execPath` is that program and must stay Bun,
// because code here starts Bun scripts through it. The executable built beside it (with bytecode, so
// a launch parses nothing) has the path of the Bun that built it written in for that reason.
//
//   bun scripts/buildTuiBundle.ts [<directory of bundles>]
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { SERVER_STYLED_THEME_CSS } from '../lib/themes'
import { bunIdentity, EDITED_STATUS, packageRoot, pruneBundles, TUI_BUNDLES } from '../bin/tui-bundle.mjs'
import { TUI_ENGINE_ENV } from '../lib/tuiAllocatorEnv.mjs'

type LoadResult = { contents: string; loader: 'js' | 'ts' | 'tsx' } | undefined
type Build = {
  onResolve(options: { filter: RegExp }, resolve: (args: { path: string }) => { path: string; external?: boolean } | undefined): void
  onLoad(options: { filter: RegExp }, load: (args: { path: string }) => LoadResult | Promise<LoadResult>): void
}
type BuildResult = { success: boolean; logs: unknown[]; metafile?: { inputs: Record<string, unknown> } }
const bun = (globalThis as unknown as { Bun: { build(options: unknown): Promise<BuildResult>; resolveSync(id: string, from: string): string } }).Bun

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OPENTUI = path.dirname(bun.resolveSync('@opentui/core', root))
const RENDERERS = [...new Set(readFileSync(path.join(OPENTUI, 'package.json'), 'utf8').match(/@opentui\/core-[\w-]+/g))]

/** Every worker the code starts, by the path it passes to `startWorker` (tui/opentui/workerProcess.ts) or `tuiWorkerUrl`. */
export function tuiWorkerPaths(): string[] {
  const found = new Set<string>()
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'vendor') walk(file)
      } else if (/\.tsx?$/.test(entry.name) && !/Smoke|Perf/.test(entry.name)) {
        for (const match of readFileSync(file, 'utf8').matchAll(/(?:tuiWorkerUrl|startWorker)\(\s*'([^']+)'/g)) found.add(match[1]!)
      }
    }
  }
  walk(path.join(root, 'tui'))
  walk(path.join(root, 'plugins'))
  return [...found].sort()
}

const REACT_PRODUCTION: Record<string, string> = {
  'react/index.js': 'react.production.js',
  'react/jsx-runtime.js': 'react-jsx-runtime.production.js',
  'react-reconciler/index.js': 'react-reconciler.production.js',
  'react-reconciler/constants.js': 'react-reconciler-constants.production.js',
  'scheduler/index.js': 'scheduler.production.js',
}

/** React's production build and nothing else's: the same scope as tui/opentui/reactProduction.ts. */
function reactProduction(file: string): LoadResult {
  const entry = file.split(/[\\/]/).slice(-2).join('/')
  if (entry === 'react/jsx-dev-runtime.js') {
    return {
      loader: 'js',
      contents: `const p = require('./cjs/react-jsx-runtime.production.js')\nmodule.exports = { ...p, jsxDEV: (type, config, key) => p.jsx(type, config, key) }`,
    }
  }
  const target = REACT_PRODUCTION[entry]
  return target ? { loader: 'js', contents: `module.exports = require('./cjs/${target}')` } : undefined
}

/** pierreLight.ts finds two packages' internal files at run time; here the bundler can take them in. */
function pierreLight(): string | null {
  const diffs = path.dirname(bun.resolveSync('@pierre/diffs', root))
  const trees = path.dirname(bun.resolveSync('@pierre/trees', root))
  const files = [
    `${diffs}/utils/parsePatchFiles.js`,
    `${diffs}/utils/cleanLastNewline.js`,
    `${trees}/path-store/src/path.js`,
    `${trees}/path-store/src/sort.js`,
  ]
  if (!files.every((file) => existsSync(file))) return null
  const [patches, newline, treePath, treeSort] = files.map((file) => JSON.stringify(file))
  return `
    export { parsePatchFiles } from ${patches}
    export { cleanLastNewline } from ${newline}
    import { parseInputPath } from ${treePath}
    import { comparePreparedPaths } from ${treeSort}
    export const pierreLightSource = 'internal'
    export const sortTreePaths = (paths: readonly string[]): string[] => (paths.map(parseInputPath).sort(comparePreparedPaths) as { path: string }[]).map(entry => entry.path)`
}

/**
 * A plugin manifest is data, and there are ~100 of them. Written as code, the engine keeps the whole
 * literal compiled for as long as the app runs: 2.6MB in each isolate. Parsed, it keeps the objects.
 * The themes' web colours stay out: the terminal has its own palettes.
 */
async function manifestData(file: string): Promise<LoadResult> {
  const exported = Object.entries((await import(pathToFileURL(file).href)) as Record<string, unknown>)
  const data = JSON.stringify(Object.fromEntries(exported))
  if (!isDeepStrictEqual(JSON.parse(data), Object.fromEntries(exported))) return
  const terminal = JSON.stringify(JSON.parse(data), (key, value) =>
    key === 'rules' && typeof value === 'string' ? undefined : key === 'css' && typeof value === 'string' ? SERVER_STYLED_THEME_CSS : value,
  )
  return {
    loader: 'js',
    contents: `const data = JSON.parse(${JSON.stringify(terminal)})\n${exported.map(([name]) => `export const ${name} = data.${name}`).join('\n')}`,
  }
}

/** Code that asks where it lives gets its place in the checkout, not the bundle's. */
function ownLocation(file: string, source: string): string {
  const literal = JSON.stringify
  const url = literal(pathToFileURL(file).href)
  return source
    .replace(/\bimport\.meta\.url\b/g, url)
    .replace(/\bimport\.meta\.(?:dirname|dir)\b/g, literal(path.dirname(file)))
    .replace(/\bimport\.meta\.(?:filename|path)\b/g, literal(file))
    .replace(/\bimport\.meta\.main\b/g, 'false')
}

/** Packages loaded from node_modules when they are needed, if at all. */
const EXTERNAL = ['playwright-core', 'electron', 'typescript']

/** A program has no folder to find a package from, so it is given the files themselves. */
const executablePlugin = {
  name: 'brumby-tui-executable',
  setup(build: Build) {
    build.onResolve({ filter: new RegExp(`^(?:${EXTERNAL.join('|')})$`) }, ({ path: id }) => {
      try {
        return { path: bun.resolveSync(id, root), external: true }
      } catch {
        return undefined
      }
    })
    // The library the package would embed, to be unpacked into a temporary file by each launch.
    build.onLoad({ filter: /[\\/]@opentui[\\/]core-[^\\/]+[\\/]index\.[^\\/]+$/ }, ({ path: file }) => {
      const library = readdirSync(path.dirname(file)).find((name) => /\.(?:dylib|so|dll)$/.test(name))
      return library ? { loader: 'js', contents: `export default ${JSON.stringify(path.join(path.dirname(file), library))}` } : undefined
    })
  },
}

const own = (file: string) => path.relative(root, file).replaceAll(path.sep, '/')

/** What a build uses in place of a file. The result holds no path of this machine. */
function replacement(file: string): LoadResult | Promise<LoadResult> {
  if (/[\\/]node_modules[\\/](?:react|react-reconciler|scheduler)[\\/][^\\/]+\.js$/.test(file)) return reactProduction(file)
  if (own(file) === 'tui/opentui/reactProduction.ts') return { loader: 'ts', contents: 'export {}' }
  if (own(file) === 'tui/opentui/pierreLight.ts') {
    const contents = pierreLight()
    if (contents) return { loader: 'ts', contents }
  }
  return /^plugins\/[^/]+\/manifest\.ts$/.test(own(file)) ? manifestData(file) : undefined
}

/** For a program that runs on other machines (scripts/buildDesktopBinary.ts). */
export const portablePlugin = {
  name: 'brumby-portable',
  setup(build: Build) {
    build.onLoad(
      {
        filter:
          /(?:[\\/]node_modules[\\/](?:react|react-reconciler|scheduler)[\\/][^\\/]+\.js|[\\/]opentui[\\/](?:reactProduction|pierreLight)\.ts|[\\/]plugins[\\/][^\\/]+[\\/]manifest\.ts)$/,
      },
      ({ path: file }) => replacement(file),
    )
  },
}

const plugin = {
  name: 'brumby-tui',
  setup(build: Build) {
    build.onLoad({ filter: /\.(?:[cm]?js|tsx?)$/ }, ({ path: file }) => {
      if (own(file) === 'tui/opentui/workerUrl.ts') return
      const replaced = replacement(file)
      if (replaced) return replaced
      const source = readFileSync(file, 'utf8')
      if (!source.includes('import.meta.')) return
      return { loader: file.endsWith('x') ? 'tsx' : file.endsWith('ts') ? 'ts' : 'js', contents: ownLocation(file, source) }
    })
  },
}

/** The engine settings this Bun starts with. It refuses to run at all with one it does not know. */
function supportedEngineSettings(): string[] {
  const starts = (settings: string[]) => {
    const run = spawnSync(process.execPath, ['-e', 'process.stdout.write("ok")'], {
      encoding: 'utf8',
      timeout: 10_000,
      env: { ...process.env, ...Object.fromEntries(settings.map((name) => [name, TUI_ENGINE_ENV[name as keyof typeof TUI_ENGINE_ENV]])) },
    })
    return run.status === 0 && run.stdout === 'ok'
  }
  const all = Object.keys(TUI_ENGINE_ENV)
  if (starts(all)) return all
  const known = all.filter((name) => starts([name]))
  return starts(known) ? known : []
}

const ICONS = { darwin: 'app/icon.png', win32: 'app/favicon.ico' } as Record<string, string | undefined>
const SET_ICON = `ObjC.import('AppKit')
function run([icon, program]) {
  return $.NSWorkspace.sharedWorkspace.setIconForFileOptions($.NSImage.alloc.initWithContentsOfFile(icon), program, 0)
}`
/** Shows Brumby's icon for the program in Finder. macOS keeps it beside the file's contents, so the signature the system runs it by stays good. Without a desktop session there is none. */
function giveIcon(program: string) {
  if (process.platform !== 'darwin') return
  spawnSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SET_ICON, path.join(root, ICONS.darwin!), program], { stdio: 'ignore', timeout: 10_000 })
}

/** The app as one program, or null where that cannot be built or does not start. */
async function buildExecutable(outfile: string, options: Record<string, unknown>, workers: string[], ahead: boolean): Promise<BuildResult | null> {
  const windows = process.platform === 'win32' ? { windows: { icon: path.join(root, ICONS.win32!), title: 'Brumby' } } : {}
  try {
    const result = await bun.build({
      ...options,
      // Compiled ahead of time the app needs a quarter less memory and half the CPU (docs/notes/tui-memory.md, "The
      // ceiling"). Type errors stop such a build, and so may anything else: it is still experimental in Bun.
      ...(ahead ? { compile: { outfile, aot: true, allowCodeFromDisk: true, ...windows } } : { compile: { outfile, ...windows }, bytecode: true }),
      define: { ...(options.define as object), 'process.execPath': JSON.stringify(process.execPath) },
      // Only this platform's renderer is installed; the others stay unresolved behind their own checks.
      external: [
        'chromium-bidi/*',
        ...RENDERERS.filter((name) => {
          try {
            bun.resolveSync(name, OPENTUI)
            return false
          } catch {
            return true
          }
        }),
      ],
      plugins: [executablePlugin, plugin],
    })
    // The system also checks a new program the first time it runs, which takes seconds: better here than at a launch.
    const run =
      result.success &&
      spawnSync(outfile, [], {
        cwd: tmpdir(),
        encoding: 'utf8',
        timeout: 60_000,
        env: { ...process.env, BRUMBY_TUI_SELF_TEST: workers.join() },
      })
    if (run && run.status === 0) {
      giveIcon(outfile)
      return result
    }
    console.error(run ? run.stderr || run.error : result.logs)
  } catch (error) {
    console.error(error)
  }
  rmSync(outfile, { force: true })
  return null
}

class EditedError extends Error {}

/** Builds into `outdir`, which appears only once it is complete. */
export async function buildTuiBundle(outdir: string): Promise<void> {
  const started = Date.now()
  const partial = `${outdir}.${process.pid}.tmp`
  rmSync(partial, { recursive: true, force: true })
  mkdirSync(partial, { recursive: true })
  try {
    process.chdir(root)
    const workers = tuiWorkerPaths()
    const options = {
      entrypoints: ['tui/opentui/main.tsx', ...workers.map((worker) => `${worker}.ts`)],
      root: '.',
      target: 'bun',
      format: 'esm',
      splitting: true,
      metafile: true,
      // The engine keeps every name it meets as a string, in each worker again. A stack trace is
      // read through the source map, which is only opened for one.
      minify: true,
      sourcemap: 'linked',
      define: { BRUMBY_TUI_BUILD: JSON.stringify(path.basename(outdir)) },
    }
    const settings = supportedEngineSettings()
    const executable = `brumby-tui${process.platform === 'win32' ? '.exe' : ''}`
    let result =
      (await buildExecutable(path.join(partial, executable), options, workers, true)) ??
      (await buildExecutable(path.join(partial, executable), options, workers, false))
    const compiled = result !== null
    result ??= await bun.build({ ...options, outdir: partial, external: ['@opentui/core-*', 'chromium-bidi/*', ...EXTERNAL], plugins: [plugin] })
    if (!result.success) throw new Error(result.logs.map(String).join('\n'))
    const inputs = Object.keys(result.metafile?.inputs ?? {})
      .map((file) => path.resolve(root, file))
      .filter((file) => existsSync(file))
    if (inputs.length < 100) throw new Error('the bundler did not say what it read')
    // The Bun written into the program has to still be there.
    writeFileSync(
      path.join(partial, 'inputs.json'),
      JSON.stringify(
        [...inputs, process.execPath].map((file) => {
          const { size, mtimeMs } = statSync(file)
          if (mtimeMs >= started) throw new EditedError(`${file} changed during the build`)
          return [file, size, mtimeMs]
        }),
      ),
    )
    writeFileSync(
      path.join(partial, 'engine.json'),
      JSON.stringify({ root: packageRoot, bun: bunIdentity(process.execPath), settings, ...(compiled ? { executable } : {}) }),
    )
    rmSync(outdir, { recursive: true, force: true })
    renameSync(partial, outdir)
  } finally {
    rmSync(partial, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const bundles = path.resolve(args.find((arg) => !arg.startsWith('--')) ?? TUI_BUNDLES)
  try {
    await buildTuiBundle(path.join(bundles, String(Date.now())))
  } catch (error) {
    console.error(error)
    process.exit(error instanceof EditedError ? EDITED_STATUS : 1)
  }
  pruneBundles(bundles)
}
