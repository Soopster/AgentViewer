// Makes the desktop app's copy of the built web server small. What it leaves out or compresses, and what reads each
// of those: docs/notes/desktop.md, "Size".
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { constants, zstdCompressSync } from 'node:zlib'
import { PACKED } from '../lib/packedPackage'

function filesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesIn(path.join(dir, entry.name)) : [path.join(dir, entry.name)],
  )
}

function compress(file: string): void {
  const { mode } = statSync(file)
  writeFileSync(`${file}.zst`, zstdCompressSync(readFileSync(file), { params: { [constants.ZSTD_c_compressionLevel]: 19 } }))
  chmodSync(`${file}.zst`, mode)
  rmSync(file)
}

/** lib/packedPackage.ts unpacks it. */
export function packPackage(folder: string): void {
  const hash = createHash('sha256')
  for (const file of filesIn(folder).sort()) {
    hash.update(path.relative(folder, file)).update('\0').update(readFileSync(file))
    if (statSync(file).size > 100_000) compress(file)
  }
  writeFileSync(path.join(folder, PACKED), JSON.stringify({ key: hash.digest('hex').slice(0, 16) }))
}

/**
 * The build's own names for packages are links, which an app cannot hold. As copies the app had those packages twice, so
 * here each is a few lines that pass on the package itself.
 */
async function passOnAliases(resources: string, sources: string[]): Promise<void> {
  const folder = path.join(resources, '.next', 'node_modules')
  const names = readdirSync(folder).flatMap((name) => (name.startsWith('@') ? readdirSync(path.join(folder, name)).map((inner) => `${name}/${inner}`) : [name]))
  for (const alias of names) {
    const name = alias.replace(/-[0-9a-f]{16}$/, '')
    if (name === alias) throw new Error(`${alias} is not a name the build makes`)
    const asked = new Set(sources.flatMap((source) => [...source.matchAll(new RegExp(`["']${alias}(/[^"']+)?["']`, 'g'))].map((match) => match[1] ?? '')))
    if (!asked.size) throw new Error(`Nothing asks for ${alias}`)
    const target = path.join(folder, alias)
    rmSync(target, { recursive: true })
    mkdirSync(target)
    const exported: Record<string, string> = {}
    for (const [index, sub] of [...asked].entries()) {
      const id = JSON.stringify(name + sub)
      const module = (await import(name + sub)) as object
      exported[`.${sub}`] = `./${index}.mjs`
      writeFileSync(path.join(target, `${index}.mjs`), `export * from ${id}\n${'default' in module ? `export { default } from ${id}\n` : ''}`)
    }
    writeFileSync(path.join(target, 'package.json'), JSON.stringify({ name: alias, type: 'module', exports: exported }))
  }
}

/** The server's code is in its program. Only the processes it starts read files of the build, and Next reads its manifests. */
function keepHelperCode(server: string, modules: string): void {
  const code = new Map(
    filesIn(server)
      .filter((file) => file.endsWith('.js'))
      .map((file) => [path.basename(file), file]),
  )
  const helpers = [...code.keys()].filter((name) => name.startsWith('[worker thread]'))
  if (helpers.length < 2) throw new Error("The build no longer names its helpers' files as it did")
  const kept = new Set<string>()
  for (const todo = helpers; todo.length;) {
    const name = todo.pop()!
    if (kept.has(code.get(name)!)) continue
    kept.add(code.get(name)!)
    for (const [, other] of readFileSync(code.get(name)!, 'utf8').matchAll(/([^"'`/\\]+\.js)["'`]/g)) if (code.has(other!)) todo.push(other!)
  }
  // In the server's program too, so on disk only if a helper reads it.
  if (![...kept].some((file) => readFileSync(file, 'utf8').includes('require("next/'))) rmSync(path.join(modules, 'next'), { recursive: true })
  for (const file of filesIn(server)) if (file.endsWith('.nft.json') || (file.endsWith('.js') && !file.endsWith('manifest.js') && !kept.has(file))) rmSync(file)
}

export async function shrinkResources(resources: string): Promise<void> {
  const modules = path.join(resources, 'node_modules')
  const server = path.join(resources, '.next', 'server')
  await passOnAliases(
    resources,
    filesIn(server)
      .filter((file) => file.endsWith('.js'))
      .map((file) => readFileSync(file, 'utf8')),
  )
  keepHelperCode(server, modules)
  // For Next's picture route, which no page of ours uses.
  for (const name of ['sharp', '@img', 'web-tree-sitter/debug']) rmSync(path.join(modules, name), { recursive: true, force: true })
  rmSync(path.join(resources, 'server.js'))
  for (const file of filesIn(path.join(resources, 'tui', 'tree-sitter-assets'))) if (file.endsWith('.wasm')) compress(file)
  const copilot = path.join(modules, '@microsoft', `copilot-sdk-${process.platform}-${process.arch}`)
  if (!existsSync(copilot)) throw new Error(`The build did not include ${copilot}`)
  packPackage(copilot)
}
