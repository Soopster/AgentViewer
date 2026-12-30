// The bundle the terminal app is launched from: when it is used, what it is built with, and that it runs.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  EDITED_STATUS,
  isCurrentBundle,
  noteBundleUse,
  oldBunWarning,
  packageRoot,
  pruneBundles,
  tuiCommand,
  tuiEngineEnv,
  tuiEntrypoint,
} from '../bin/tui-bundle.mjs'
import { dropTuiAllocatorEnv, TUI_ENGINE_ENV, withTuiAllocatorEnv } from '../lib/tuiAllocatorEnv.mjs'
import { buildTuiBundle, tuiWorkerPaths } from './buildTuiBundle'

const scratch = mkdtempSync(path.join(tmpdir(), 'tui-bundle-smoke-'))
// Inside the package, or the bundle cannot find the native renderer.
const root = path.resolve('node_modules/.cache/brumby-tui-smoke', String(process.pid), 'brumby-tui')
try {
  const bun = { command: process.execPath, args: [] as string[] }
  const entrypointFor = (env: Record<string, string>) => tuiEntrypoint(bun, env as unknown as NodeJS.ProcessEnv, root)
  const bundle = path.join(root, '1001')
  await buildTuiBundle(bundle)
  const entry = path.join(bundle, `brumby-tui${process.platform === 'win32' ? '.exe' : ''}`)
  assert(existsSync(entry), 'the program was not built, or did not pass its own test')
  assert.equal(entrypointFor({}), entry, 'a current bundle is not the one launched')
  if (process.platform === 'darwin')
    assert.match(spawnSync('/usr/bin/xattr', [entry], { encoding: 'utf8' }).stdout, /com\.apple\.ResourceFork/, 'the program has no icon')
  assert.match(entrypointFor({ BRUMBY_TUI_BUNDLE: '0' }), /main\.tsx$/)
  const engineFile = path.join(bundle, 'engine.json'),
    builtHere = readFileSync(engineFile, 'utf8')
  writeFileSync(engineFile, JSON.stringify({ ...JSON.parse(builtHere), root: '/another/checkout/' }))
  assert.match(
    tuiEntrypoint({ command: path.join(scratch, 'no-bun'), args: [] }, {} as NodeJS.ProcessEnv, root),
    /main\.tsx$/,
    "a bundle copied from another checkout runs that one's app",
  )
  rmSync(path.join(root, 'failed'))
  writeFileSync(engineFile, builtHere)
  assert.match(entrypointFor({ BRUMBY_TUI_REACT_DEV: '1' }), /main\.tsx$/)
  assert.deepEqual(tuiCommand(entry, bun, ['--x']), { command: entry, args: ['--x'] })
  assert.deepEqual(tuiCommand('/b/1/tui/opentui/main.js', { command: 'bun', args: ['-y'] }, ['--x']), {
    command: 'bun',
    args: ['-y', 'run', '/b/1/tui/opentui/main.js', '--x'],
  })

  // Everything read has to be watched, or an edit leaves the old app running.
  const inputs = JSON.parse(readFileSync(path.join(bundle, 'inputs.json'), 'utf8')) as [string, number, number][]
  for (const file of [
    'tui/opentui/App.tsx',
    'tui/format.ts',
    'lib/sessionReads.ts',
    'plugins/git/manifest.ts',
    'plugins/git/tui/GitPopover.tsx',
    'lib/adapters/claude.ts',
    process.execPath,
  ]) {
    assert(
      inputs.some(([input]) => input === path.resolve(file)),
      `an edit to ${file} would not be noticed`,
    )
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
  const test = (workers: string[]) =>
    spawnSync(entry, [], {
      cwd: scratch,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...withTuiAllocatorEnv(process.env, engine), BRUMBY_TUI_SELF_TEST: workers.join() },
    })
  const run = test(tuiWorkerPaths())
  assert.equal(run.status, 0, run.stderr)
  assert.equal(run.stdout.trim(), process.execPath)
  assert.equal(test(['tui/opentui/noSuchWorker']).status, 1, 'the self-test passes without its worker')
  assert(!/\breact(?:-reconciler)?\.development\.js/.test(readFileSync(entry, 'latin1')), "the program holds React's development build")

  // Workers run in one other process of the program (tui/opentui/workerProcess.ts), which ends with the app.
  const answer = await new Promise<{ id: number; data?: { value?: unknown } }>((resolve, reject) => {
    const { NODE_CHANNEL_FD: _, ...clean } = process.env
    const child = (
      globalThis as unknown as {
        Bun: { spawn(command: string[], options: object): { send(value: unknown): void; exited: Promise<number>; disconnect(): void } }
      }
    ).Bun.spawn([entry], {
      env: { ...withTuiAllocatorEnv(clean, engine), BRUMBY_TUI_WORKER_PROCESS: '1' },
      stdin: 'ignore',
      stdout: 'ignore',
      stderr: 'inherit',
      serialization: 'advanced',
      ipc: (message: { id: number }) => {
        child.disconnect()
        void child.exited.then(() => resolve(message))
      },
    })
    setTimeout(() => reject(new Error('the worker process never answered')), 30_000).unref()
    child.send({ id: 7, start: 'tui/opentui/pluginServiceWorker' })
    child.send({ id: 7, data: { id: 1, service: 'mattSkills', method: 'readMattSkills', args: [process.cwd()] } })
  })
  assert.equal(answer.id, 7)
  assert(answer.data?.value, `a plugin service failed in the program: ${JSON.stringify(answer)}`)

  // Without a current bundle the launch waits for one. A build that fails is not waited for again at
  // the next launch; one that was edited under is tried twice, and is no failure.
  const calls = path.join(scratch, 'calls'),
    stub = path.join(scratch, 'stub-bun')
  const builds = () =>
    readFileSync(calls, 'utf8')
      .split('\n')
      .filter((line) => line.includes('buildTuiBundle.ts')).length
  const launchWith = (status: number, folder: string) => {
    writeFileSync(stub, `#!/bin/sh\necho "$@" >> '${calls}'\n[ "$1" = --version ] && echo 1.5.0 && exit 0\nexit ${status}\n`, { mode: 0o755 })
    return tuiEntrypoint({ command: stub, args: [] }, process.env, path.join(scratch, folder))
  }
  if (process.platform !== 'win32') {
    assert.match(launchWith(1, 'fails'), /main\.tsx$/)
    assert.equal(builds(), 1, 'a launch without a bundle did not build one')
    assert.match(launchWith(1, 'fails'), /main\.tsx$/)
    assert.equal(builds(), 1, 'every launch waits for a build that fails')
    assert.match(launchWith(EDITED_STATUS, 'edited'), /main\.tsx$/)
    assert.equal(builds(), 3)
    launchWith(EDITED_STATUS, 'edited')
    assert.equal(builds(), 5, 'an edit during a build was taken for a failure')
    const before = path.join(scratch, 'at-work', '5')
    mkdirSync(before, { recursive: true })
    writeFileSync(path.join(before, 'engine.json'), JSON.stringify({ root: packageRoot, settings: [], executable: 'brumby-tui' }))
    assert.equal(launchWith(EDITED_STATUS, 'at-work'), path.join(before, 'brumby-tui'), 'a launch waits for whoever is editing')
    assert.equal(builds(), 6)
  }
  assert.match(oldBunWarning('1.3.10\n')!, /1\.3\.10/)
  for (const version of ['1.4.2', '1.5.0', '2.0.0', '', undefined]) assert.equal(oldBunWarning(version), null)

  // Replaced bundles go, except one a window is still running from.
  mkdirSync(path.join(root, '970.99999999.tmp'))
  for (const name of ['900', '950']) {
    mkdirSync(path.join(root, name, 'tui', 'opentui'), { recursive: true })
  }
  noteBundleUse(path.join(root, '900', 'brumby-tui'), process.pid)
  pruneBundles(root)
  assert.deepEqual(readdirSync(root).sort(), ['1001', '900'], 'pruning kept an unused bundle or removed one in use')
} finally {
  rmSync(path.dirname(root), { recursive: true, force: true })
  rmSync(scratch, { recursive: true, force: true })
}
console.log('tui bundle smoke passed')
process.exit(0)
