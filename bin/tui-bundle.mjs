// What `brumby` runs for the terminal app: a bundle of the source, built first when no current one exists.
//
// Run from source the app needs over 100MB before it has opened anything (docs/notes/tui-memory.md, "The
// ceiling"), so the first launch after an update waits for the build, and the source only runs where that
// fails. Bundles live in node_modules/.cache, inside the package, so what they leave out (the native
// renderer) still resolves from them.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { TUI_ENGINE_ENV } from '../lib/tuiAllocatorEnv.mjs'

export const packageRoot = fileURLToPath(new URL('..', import.meta.url))
// tui/opentui/workerUrl.ts tells a bundle from the source by this folder's name.
export const TUI_BUNDLES = path.join(packageRoot, 'node_modules', '.cache', 'brumby-tui')
const SOURCE = path.join(packageRoot, 'tui', 'opentui', 'main.tsx')

/** Complete bundles, newest first. Their names are the times they were built. */
function bundles(root) {
  try {
    return readdirSync(root)
      .filter((name) => /^\d+$/.test(name))
      .sort((a, b) => Number(b) - Number(a))
  } catch {
    return []
  }
}

/** Whether every file the bundle was made from is still the one it read. */
export function isCurrentBundle(bundle) {
  try {
    return JSON.parse(readFileSync(path.join(bundle, 'inputs.json'), 'utf8')).every(([file, size, mtimeMs]) => {
      const now = statSync(file)
      return now.size === size && now.mtimeMs === mtimeMs
    })
  } catch {
    return false
  }
}

function isRunning(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

const engineOf = (bundle) => JSON.parse(readFileSync(path.join(bundle, 'engine.json'), 'utf8'))

/** The bundle a launched file belongs to: the program in its folder, or the script two folders down. */
function bundleOf(entrypoint) {
  const folder = path.dirname(entrypoint)
  return entrypoint.endsWith('.js') ? path.join(folder, '..', '..') : folder
}

/** What to run for an entrypoint: a program is run as it is, and a script by Bun. */
export function tuiCommand(entrypoint, bunLauncher, args) {
  return /\.(?:js|tsx)$/.test(entrypoint)
    ? { command: bunLauncher.command, args: [...bunLauncher.args, 'run', entrypoint, ...args] }
    : { command: entrypoint, args }
}

/** Which Bun a file is: a different one may not know the same settings. */
export function bunIdentity(command) {
  const file = realpathSync(command)
  const { size, mtimeMs } = statSync(file)
  return JSON.stringify([file, size, mtimeMs])
}

/** The engine settings the bundle's build tried on the Bun about to run it; none for anything else. */
export function tuiEngineEnv(entrypoint, bunLauncher) {
  if (entrypoint === SOURCE) return {}
  try {
    const { bun, settings, executable } = engineOf(bundleOf(entrypoint))
    // A program holds the Bun they were tried on.
    if (!executable && bun !== bunIdentity(bunLauncher.command)) return {}
    return Object.fromEntries(settings.filter((name) => Object.hasOwn(TUI_ENGINE_ENV, name)).map((name) => [name, TUI_ENGINE_ENV[name]]))
  } catch {
    return {}
  }
}

/** The engine settings a Bun starts with. It refuses to run at all with one it does not know. */
export function workingEngineEnv({ command, args = [] }) {
  const pick = (names) => Object.fromEntries(names.map((name) => [name, TUI_ENGINE_ENV[name]]))
  const starts = (names) => {
    const run = spawnSync(command, [...args, '-e', 'process.stdout.write("ok")'], {
      encoding: 'utf8',
      timeout: 10_000,
      env: { ...process.env, ...pick(names) },
    })
    return run.status === 0 && run.stdout === 'ok'
  }
  const all = Object.keys(TUI_ENGINE_ENV)
  if (starts(all)) return pick(all)
  const known = all.filter((name) => starts([name]))
  return starts(known) ? pick(known) : {}
}

/** Removes replaced bundles. One a window is still running keeps its files: it loads parts of itself on demand. */
export function pruneBundles(root = TUI_BUNDLES, keep = 1) {
  // What a build that was interrupted left.
  try {
    for (const name of readdirSync(root)) {
      const builder = /^\d+\.(\d+)\.tmp$/.exec(name)?.[1]
      if (builder && !isRunning(Number(builder))) rmSync(path.join(root, name), { recursive: true, force: true })
    }
  } catch {
    /* Nothing was built here, or another launch is removing it. */
  }
  for (const name of bundles(root).slice(keep)) {
    const bundle = path.join(root, name)
    try {
      const inUse = readdirSync(bundle).some((file) => file.startsWith('run-') && isRunning(Number(file.slice(4))))
      if (!inUse) rmSync(bundle, { recursive: true, force: true })
    } catch {
      /* Another launch is removing it. */
    }
  }
}

/** Marks the bundle `entrypoint` belongs to as in use by `pid`. */
export function noteBundleUse(entrypoint, pid) {
  if (entrypoint === SOURCE) return
  try {
    writeFileSync(path.join(bundleOf(entrypoint), `run-${pid}`), '')
  } catch {
    /* Only pruning reads it. */
  }
}

const BUILD_MS = 180_000
/** After a failed build, launches run the source for this long before one waits again. */
const RETRY_MS = 60 * 60_000
/** The build's exit status when a source file changed under it: nothing is wrong, and another try may do. */
export const EDITED_STATUS = 75
/** Before this, Bun kept ~0.2MB of every worker that ended, and this app ends them all the time. */
const FIRST_BUN = [1, 4, 2]

/** What to tell somebody whose Bun leaks, or null. */
export function oldBunWarning(version) {
  const parts = /^(\d+)\.(\d+)\.(\d+)/
    .exec(version ?? '')
    ?.slice(1)
    .map(Number)
  const difference = parts && parts.map((part, i) => part - FIRST_BUN[i]).find(Boolean)
  return difference < 0 ? `Bun ${version.trim()} leaks memory while Brumby runs. Bun ${FIRST_BUN.join('.')} and later do not: bun upgrade` : null
}

/** The newest complete bundle and what it runs, current or not. */
function lastBundle(root) {
  const newest = bundles(root)[0]
  if (!newest) return null
  const bundle = path.join(root, newest)
  try {
    const { root: builtIn, executable } = engineOf(bundle)
    // Its paths are absolute: in a copied checkout they are still the original's, whose app it would run.
    return builtIn === packageRoot ? { bundle, entrypoint: path.join(bundle, executable ?? path.join('tui', 'opentui', 'main.js')) } : null
  } catch {
    return null
  }
}

function build(bunLauncher, env, root) {
  const failed = path.join(root, 'failed')
  try {
    if (Date.now() - statSync(failed).mtimeMs < RETRY_MS) return false
  } catch {
    /* It has not. */
  }
  const warning = oldBunWarning(spawnSync(bunLauncher.command, [...bunLauncher.args, '--version'], { encoding: 'utf8', windowsHide: true }).stdout)
  if (warning) console.error(warning)
  console.error('Preparing Brumby (about 15 seconds, once after each update)…')
  const run = () =>
    spawnSync(bunLauncher.command, [...bunLauncher.args, 'run', path.join(packageRoot, 'scripts', 'buildTuiBundle.ts'), root], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: BUILD_MS,
      env: { ...env, NODE_ENV: undefined },
    })
  let { status, signal } = run()
  // Somebody is at work on the source, and would outrun the next build too.
  if (status === EDITED_STATUS && lastBundle(root)) {
    console.error('Brumby changed while it was being prepared: starting the version prepared before that.')
    return true
  }
  if (status === EDITED_STATUS) ({ status, signal } = run())
  if (signal === 'SIGINT') process.exit(130)
  try {
    if (status === 0) rmSync(failed, { force: true })
    else if (status !== EDITED_STATUS) {
      mkdirSync(root, { recursive: true })
      writeFileSync(failed, '')
    }
  } catch {
    /* The next launch tries again. */
  }
  return status === 0
}

/**
 * The file to launch (tuiCommand), once it is there. `BRUMBY_TUI_BUNDLE=0` always runs the source, as does asking for
 * React's development build, which a bundle does not hold.
 */
export function tuiEntrypoint(bunLauncher, env = process.env, root = TUI_BUNDLES) {
  if (env.BRUMBY_TUI_BUNDLE === '0' || env.BRUMBY_TUI_REACT_DEV === '1') return SOURCE
  const newest = lastBundle(root)
  if (newest && isCurrentBundle(newest.bundle)) return newest.entrypoint
  return build(bunLauncher, env, root) ? (lastBundle(root)?.entrypoint ?? SOURCE) : SOURCE
}
