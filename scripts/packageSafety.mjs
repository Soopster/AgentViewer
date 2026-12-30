// Shared by standalone assembly, desktop staging and final package checks.
// All package paths here use "/" regardless of the build host.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { cpSync, existsSync, lstatSync, readdirSync, readlinkSync, realpathSync, rmSync } from 'node:fs'
import { DESKTOP_WEB, WEB_PROGRAM, WEB_PROGRAM_SETTINGS } from '../bin/web-program.mjs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

const privateNames = new Set([
  '.brumby',
  '.brumby-data',
  '.brumby-worktrees',
  '.git',
  '.claude',
  '.agents',
  '.codex',
  '.kiro',
  '.opencode',
  '.remember',
  '.aws',
  '.ssh',
  '.npmrc',
  '.gnupg',
  '.config',
  '.cursor',
  '.vscode',
  '.idea',
  '.pi',
  '.env',
  'remote-access.json',
  'session-instances.json',
  'git-drafts',
])
// The bundled Copilot and Pi SDKs use these names for shipped metadata.
const sdkMetadata = new Set(['.plugin', '.mcp.json', '.manifest.json', '.release-target'])
const scratch = new Set(['memory', 'tmp', 'work', 'run-artifacts', 'src-tauri', 'design'])
const runtimeRoots = new Set([
  '.next',
  'node_modules',
  'server.js',
  WEB_PROGRAM,
  DESKTOP_WEB,
  WEB_PROGRAM_SETTINGS,
  'package.json',
  'public',
  'app',
  'bin',
  'channels',
  'components',
  'editors',
  'lib',
  'plugins',
  'scripts',
  'tui',
  'workers',
  'typescript-lsp',
])

// In a checkout, unexpected source directories (even ordinary names such as
// lib/personal-notes) must not enter a package through a broad files glob.
// Do not depend on Git when assembling from a source archive.
const checkout = fileURLToPath(new URL('..', import.meta.url))
const directories = new Set()
if (existsSync(join(checkout, '.git'))) {
  const paths = execFileSync('git', ['ls-files', '--cached', '-z'], {
    cwd: checkout,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  for (const file of paths.split('\0')) {
    for (let i = file.indexOf('/'); i !== -1; i = file.indexOf('/', i + 1)) {
      directories.add(file.slice(0, i))
    }
  }
}

export function privatePath(path, npm = false) {
  const parts = path.split('/')
  const dependency = parts[0] === 'node_modules' || path.startsWith('.next/node_modules/')
  if (!npm && !runtimeRoots.has(parts[0])) return true
  const generated = dependency || parts[0] === '.next' || parts[0] === 'typescript-lsp'
  if (!generated && directories.size && parts.length > 1 && !directories.has(path.slice(0, path.lastIndexOf('/')))) return true
  return parts.some((name, index) => {
    if (npm && index === 0 && name === '.agents' && /^\.agents\/skills\/(coordinate-agents|adaptive-ui|brumby-plugins)\//.test(path)) return false
    const lower = name.toLowerCase()
    if (privateNames.has(lower) || lower.startsWith('.env.')) return true
    if (dependency) return name.startsWith('.') && !(index === 0 && name === '.next') && !sdkMetadata.has(name)
    if (scratch.has(lower) || /\.(sqlite(-.*)?|pem|key|p12|pfx|log)$/.test(lower)) return true
    if (!name.startsWith('.')) return false
    return !(name === '.next' && index === 0 && !npm) && name !== '.well-known' && path !== 'channels/.mcp.json'
  })
}

function relativePath(root, file) {
  return relative(root, file).split(sep).join('/')
}

// Next points hashed module aliases at dependencies inside this same output.
// Never traverse links from a checkout, a public asset or a dependency.
function aliasTarget(root, file, path) {
  if (!/^\.next\/node_modules\/(?:@[^/]+\/)?[^/]+$/.test(path) || isAbsolute(readlinkSync(file))) return null
  const target = resolve(dirname(file), readlinkSync(file))
  const dest = relativePath(root, target)
  if (!/^node_modules\/(?:@[^/]+\/)?[^/]+$/.test(dest) || privatePath(dest)) return null
  try {
    return realpathSync(target) === join(realpathSync(root), dest) && lstatSync(target).isDirectory() ? target : null
  } catch {
    return null
  }
}

export function checkTree(root, { prune = false, aliases = false } = {}) {
  if (!lstatSync(root).isDirectory()) throw new Error('Expected a package directory: ' + root)
  function visit(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name)
      const path = relativePath(root, file)
      if (privatePath(path) || (entry.isSymbolicLink() && !(aliases && aliasTarget(root, file, path)))) {
        if (!prune) throw new Error('Unsafe package path: ' + path)
        rmSync(file, { recursive: true, force: true })
      } else if (entry.isDirectory()) visit(file)
    }
  }
  visit(root)
}

// Always filter during copying, including the separately assembled public,
// static and TypeScript resources. Materialize only validated SDK aliases.
export function copyTree(source, root, prefix = '') {
  if (!lstatSync(source).isDirectory()) throw new Error('Expected a real directory: ' + source)
  const links = []
  cpSync(source, join(root, prefix), {
    recursive: true,
    filter(file) {
      if (file === source) return true
      const path = relativePath(source, file)
      if (privatePath(prefix ? prefix + '/' + path : path)) return false
      if (!lstatSync(file).isSymbolicLink()) return true
      const target = !prefix && aliasTarget(source, file, path)
      if (target) links.push([target, path])
      return false
    },
  })
  for (const [target, path] of links) copyTree(target, root, path)
}
