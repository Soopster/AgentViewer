// What `agent-viewer` runs for the terminal app: a bundle of the source when a current one
// exists, else the source itself, with a bundle built behind it for the next launch.
//
// A launch never waits for a build, and a bundle that is missing, out of date or broken only
// costs the source's slower start. Bundles live in node_modules/.cache, inside the package, so
// what they leave out (the native renderer) still resolves from them.
import { spawn } from 'node:child_process'
import { readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { TUI_ENGINE_ENV } from '../lib/tuiAllocatorEnv.mjs'

export const packageRoot = fileURLToPath(new URL('..', import.meta.url))
// tui/opentui/workerUrl.ts tells a bundle from the source by this folder's name.
export const TUI_BUNDLES = path.join(packageRoot, 'node_modules', '.cache', 'agent-viewer-tui')
const SOURCE = path.join(packageRoot, 'tui', 'opentui', 'main.tsx')

/** Complete bundles, newest first. Their names are the times they were built. */
function bundles(root) {
  try { return readdirSync(root).filter(name => /^\d+$/.test(name)).sort((a, b) => Number(b) - Number(a)) } catch { return [] }
}

/** Whether every file the bundle was made from is still the one it read. */
export function isCurrentBundle(bundle) {
  try {
    return JSON.parse(readFileSync(path.join(bundle, 'inputs.json'), 'utf8')).every(([file, size, mtimeMs]) => {
      const now = statSync(file)
      return now.size === size && now.mtimeMs === mtimeMs
    })
  } catch { return false }
}

function isRunning(pid) {
  try { process.kill(pid, 0); return true } catch (error) { return error.code === 'EPERM' }
}

const engineOf = bundle => JSON.parse(readFileSync(path.join(bundle, 'engine.json'), 'utf8'))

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
    return Object.fromEntries(settings.filter(name => Object.hasOwn(TUI_ENGINE_ENV, name)).map(name => [name, TUI_ENGINE_ENV[name]]))
  } catch { return {} }
}

/** Removes replaced bundles. One a window is still running keeps its files: it loads parts of itself on demand. */
export function pruneBundles(root = TUI_BUNDLES, keep = 1) {
  for (const name of bundles(root).slice(keep)) {
    const bundle = path.join(root, name)
    try {
      const inUse = readdirSync(bundle).some(file => file.startsWith('run-') && isRunning(Number(file.slice(4))))
      if (!inUse) rmSync(bundle, { recursive: true, force: true })
    } catch { /* Another launch is removing it. */ }
  }
}

/** Marks the bundle `entrypoint` belongs to as in use by `pid`. */
export function noteBundleUse(entrypoint, pid) {
  if (entrypoint === SOURCE) return
  try { writeFileSync(path.join(bundleOf(entrypoint), `run-${pid}`), '') } catch { /* Only pruning reads it. */ }
}

/**
 * The file to launch (tuiCommand). `AGENT_VIEWER_TUI_BUNDLE=0` always runs the source, as does asking for
 * React's development build, which a bundle does not hold.
 */
export function tuiEntrypoint(bunLauncher, env = process.env, root = TUI_BUNDLES) {
  if (env.AGENT_VIEWER_TUI_BUNDLE === '0' || env.AGENT_VIEWER_TUI_REACT_DEV === '1') return SOURCE
  const newest = bundles(root)[0]
  if (newest && isCurrentBundle(path.join(root, newest))) {
    const bundle = path.join(root, newest)
    try {
      const { root: builtIn, executable } = engineOf(bundle)
      // Its paths are absolute: in a copied checkout they are still the original's, whose app it would run.
      if (builtIn === packageRoot) return path.join(bundle, executable ?? path.join('tui', 'opentui', 'main.js'))
    } catch { /* Built again. */ }
  }
  try {
    const build = spawn(bunLauncher.command, [...bunLauncher.args, 'run', path.join(packageRoot, 'scripts', 'buildTuiBundle.ts'), root], {
      detached: true, stdio: 'ignore', windowsHide: true,
      env: { ...env, NODE_ENV: undefined },
    })
    build.on('error', () => {})
    build.unref()
  } catch { /* The source runs either way. */ }
  return SOURCE
}
