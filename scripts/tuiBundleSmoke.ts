// The bundle the terminal app is launched from: when it is used, what it is built with, and that it runs.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { isCurrentBundle, noteBundleUse, pruneBundles, tuiCommand, tuiEngineEnv, tuiEntrypoint } from '../bin/tui-bundle.mjs'
import { dropTuiAllocatorEnv, TUI_ENGINE_ENV, withTuiAllocatorEnv } from '../lib/tuiAllocatorEnv.mjs'
import { buildTuiBundle, tuiWorkerPaths } from './buildTuiBundle'

const scratch = mkdtempSync(path.join(tmpdir(), 'tui-bundle-smoke-'))
// Inside the package, or the bundle cannot find the native renderer.
const root = path.resolve('node_modules/.cache/agent-viewer-tui-smoke', String(process.pid), 'agent-viewer-tui')
try {
  const bun = { command: process.execPath, args: [] as string[] }
  const entrypointFor = (env: Record<string, string>) => tuiEntrypoint(bun, env as unknown as NodeJS.ProcessEnv, root)
  const bundle = path.join(root, '1001')
  await buildTuiBundle(bundle)
  const entry = path.join(bundle, `agent-viewer-tui${process.platform === 'win32' ? '.exe' : ''}`)
  assert(existsSync(entry), 'the program was not built, or did not pass its own test')
  assert.equal(entrypointFor({}), entry, 'a current bundle is not the one launched')
  assert.match(entrypointFor({ AGENT_VIEWER_TUI_BUNDLE: '0' }), /main\.tsx$/)
  const engineFile = path.join(bundle, 'engine.json'), builtHere = readFileSync(engineFile, 'utf8')
  writeFileSync(engineFile, JSON.stringify({ ...JSON.parse(builtHere), root: '/another/checkout/' }))
  assert.match(tuiEntrypoint({ command: path.join(scratch, 'no-bun'), args: [] }, {} as NodeJS.ProcessEnv, root), /main\.tsx$/, 'a bundle copied from another checkout runs that one\'s app')
  writeFileSync(engineFile, builtHere)
  assert.match(entrypointFor({ AGENT_VIEWER_TUI_REACT_DEV: '1' }), /main\.tsx$/)
  assert.deepEqual(tuiCommand(entry, bun, ['--x']), { command: entry, args: ['--x'] })
  assert.deepEqual(tuiCommand('/b/1/tui/opentui/main.js', { command: 'bun', args: ['-y'] }, ['--x']), { command: 'bun', args: ['-y', 'run', '/b/1/tui/opentui/main.js', '--x'] })

  // Everything read has to be watched, or an edit leaves the old app running.
  const inputs = JSON.parse(readFileSync(path.join(bundle, 'inputs.json'), 'utf8')) as [string, number, number][]
  for (const file of ['tui/opentui/App.tsx', 'tui/format.ts', 'lib/sessionReads.ts', 'plugins/git/manifest.ts', 'plugins/git/tui/GitPopover.tsx', 'lib/adapters/claude.ts', process.execPath]) {
    assert(inputs.some(([input]) => input === path.resolve(file)), `an edit to ${file} would not be noticed`)
  }
  const edited = path.join(scratch, 'edited.ts')
  writeFileSync(edited, 'one')
  mkdirSync(path.join(scratch, '1'))
  const { size, mtimeMs } = statSync(edited)
  writeFileSync(path.join(scratch, '1', 'inputs.json'), JSON.stringify([[edited, size, mtimeMs]]))
  assert(isCurrentBundle(path.join(scratch, '1')))
  utimesSync(edited, new Date(1), new Date(1))
  assert(!isCurrentBundle(path.join(scratch, '1')), 'an edited file left the bundle current')

  // Bun refuses to start with a setting it does not know, so only a tried one may be used.
  const engine = tuiEngineEnv(entry, bun)
  assert.deepEqual(engine, TUI_ENGINE_ENV, 'this Bun no longer knows every engine setting')
  const record = path.join(bundle, 'engine.json')
  const saved = readFileSync(record, 'utf8')
  const script = path.join(bundle, 'tui', 'opentui', 'main.js')
  writeFileSync(record, JSON.stringify({ ...JSON.parse(saved), executable: undefined, bun: 'another' }))
  assert.equal(entrypointFor({}), script, 'without a program the script is not launched')
  assert.deepEqual(tuiEngineEnv(script, bun), {}, 'settings tried on one Bun were given to another')
  writeFileSync(record, saved)
  assert.deepEqual(tuiEngineEnv(path.resolve('tui/opentui/main.tsx'), bun), {})
  const env = withTuiAllocatorEnv({ PATH: '/bin', BUN_JSC_useConcurrentJIT: '1' }, engine)
  assert.equal(env.BUN_JSC_useConcurrentJIT, '1', "the user's own setting was replaced")
  assert.equal(env.BUN_JSC_numberOfGCMarkers, '1')
  dropTuiAllocatorEnv(env)
  assert.deepEqual(env, { PATH: '/bin', BUN_JSC_useConcurrentJIT: '1' }, 'engine settings reach the programs the app starts')

  // Every worker has to load from the program, and what it starts must be Bun: a compiled program
  // that starts itself instead goes on doing so without end.
  const test = (workers: string[]) => spawnSync(entry, [], { cwd: scratch, encoding: 'utf8', timeout: 60_000, env: { ...withTuiAllocatorEnv(process.env, engine), AGENT_VIEWER_TUI_SELF_TEST: workers.join() } })
  const run = test(tuiWorkerPaths())
  assert.equal(run.status, 0, run.stderr)
  assert.equal(run.stdout.trim(), process.execPath)
  assert.equal(test(['tui/opentui/noSuchWorker']).status, 1, 'the self-test passes without its worker')
  assert(!/\breact(?:-reconciler)?\.development\.js/.test(readFileSync(entry, 'latin1')), "the program holds React's development build")

  // Replaced bundles go, except one a window is still running from.
  for (const name of ['900', '950']) { mkdirSync(path.join(root, name, 'tui', 'opentui'), { recursive: true }) }
  noteBundleUse(path.join(root, '900', 'agent-viewer-tui'), process.pid)
  pruneBundles(root)
  assert.deepEqual(readdirSync(root).sort(), ['1001', '900'], 'pruning kept an unused bundle or removed one in use')
} finally {
  rmSync(path.dirname(root), { recursive: true, force: true })
  rmSync(scratch, { recursive: true, force: true })
}
console.log('tui bundle smoke passed')
process.exit(0)
