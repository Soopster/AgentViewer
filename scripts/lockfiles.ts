// Three package managers can install this project, and each resolves the packages below ours by itself, so their
// lockfiles drift apart unless something compares them.
//   bun run lockfiles        fails if they do not all hold the same packages at the same versions
//   bun run lockfiles:sync   run after changing a dependency: rewrites them all from package.json
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parse } from 'yaml'

const LOCKFILES = ['package-lock.json', 'bun.lock', 'pnpm-lock.yaml'] as const
type Lockfile = (typeof LOCKFILES)[number]
type Strings = Record<string, string>
type Manifest = { dependencies?: Strings; devDependencies?: Strings; optionalDependencies?: Strings; overrides?: Strings }
/** `name@version` of every package, what the project itself asks for, and the packages that only come inside another one. */
type Contents = { packages: Set<string>; asked: Strings; inside?: Set<string> }

const asked = (manifest: Manifest): Strings => ({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies })
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'))

const read: Record<Lockfile, (file: string) => Contents> = {
  'package-lock.json': (file) => {
    const { '': root, ...rest } = json(file).packages as Record<string, Manifest & { name?: string; version?: string; inBundle?: boolean }>
    const packages = new Set<string>()
    const inside = new Set<string>()
    for (const [at, entry] of Object.entries(rest))
      (entry.inBundle ? inside : packages).add(`${entry.name ?? at.split('node_modules/').at(-1)}@${entry.version}`)
    return { packages, asked: asked(root), inside: inside.difference(packages) }
  },
  'bun.lock': (file) => {
    // JSON with trailing commas.
    const lock = JSON.parse(readFileSync(file, 'utf8').replace(/,(\s*[}\]])/g, '$1'))
    return { packages: new Set(Object.values(lock.packages as Record<string, [string]>).map(([id]) => id)), asked: asked(lock.workspaces['']) }
  },
  'pnpm-lock.yaml': (file) => {
    const lock = parse(readFileSync(file, 'utf8'))
    const root = Object.values(lock.importers['.'] as Record<string, Record<string, { specifier: string }>>)
    const specifiers = root.flatMap((group) => Object.entries(group).map(([name, entry]) => [name, entry.specifier]))
    return { packages: new Set(Object.keys(lock.packages)), asked: Object.fromEntries(specifiers) }
  },
}

function differences(directory: string): string[] {
  const manifest = json(path.join(directory, 'package.json')) as Manifest
  const wanted = asked(manifest)
  const contents = LOCKFILES.map((name) => ({ name, ...read[name](path.join(directory, name)) }))
  const found: string[] = []
  for (const lock of contents) {
    for (const name of new Set([...Object.keys(wanted), ...Object.keys(lock.asked)]))
      if (wanted[name] !== lock.asked[name]) found.push(`${lock.name}: ${name} is ${lock.asked[name] ?? 'missing'}, package.json has ${wanted[name] ?? 'none'}`)
  }
  // pnpm leaves those out and Bun lists them like any other.
  const inside = new Set(contents.flatMap((lock) => [...(lock.inside ?? [])]))
  for (const id of [...new Set(contents.flatMap((lock) => [...lock.packages]))].filter((id) => !inside.has(id)).sort()) {
    const without = contents.filter((lock) => !lock.packages.has(id)).map((lock) => lock.name)
    if (without.length) found.push(`${id} is not in ${without.join(' or ')}`)
  }
  // pnpm does not read "overrides" in package.json, so its own copy has to say the same.
  const overrides = Object.entries(manifest.overrides ?? {}).map(([name, value]) => [name, value.startsWith('$') ? wanted[value.slice(1)] : value])
  const pnpm = (parse(readFileSync(path.join(directory, 'pnpm-workspace.yaml'), 'utf8')).overrides ?? {}) as Strings
  for (const name of new Set([...overrides.map(([name]) => name!), ...Object.keys(pnpm)])) {
    const value = Object.fromEntries(overrides)[name]
    if (value !== pnpm[name]) found.push(`pnpm-workspace.yaml: override ${name} is ${pnpm[name] ?? 'missing'}, package.json has ${value ?? 'none'}`)
  }
  return found
}

function report(found: string[]) {
  if (!found.length) return console.log('The three lockfiles hold the same packages at the same versions')
  const shown = found.slice(0, 40)
  console.error([...shown, ...(found.length > shown.length ? [`… and ${found.length - shown.length} more`] : [])].join('\n'))
  console.error('\nThe lockfiles differ. Run: bun run lockfiles:sync')
  process.exitCode = 1
}

/** npm resolves, and the other two take its versions over. In a copy, so that a failure changes nothing here. */
function sync() {
  const directory = mkdtempSync(path.join(tmpdir(), 'lockfiles-'))
  const run = (command: string, ...args: string[]) => execFileSync(command, args, { cwd: directory, stdio: 'inherit' })
  try {
    for (const file of ['.npmrc', 'bunfig.toml', 'package.json', 'package-lock.json', 'pnpm-workspace.yaml']) copyFileSync(file, path.join(directory, file))
    run('npm', 'install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund')
    run(process.execPath, 'pm', 'migrate', '-f')
    run(process.execPath, 'x', 'pnpm', 'import')
    const found = differences(directory)
    if (!found.length) for (const file of LOCKFILES) copyFileSync(path.join(directory, file), file)
    report(found)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

process.chdir(path.join(import.meta.dirname, '..'))
if (process.argv[2] === 'sync') sync()
else report(differences('.'))
