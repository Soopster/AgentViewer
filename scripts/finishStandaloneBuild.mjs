import { constants, cpSync, existsSync, lstatSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const standaloneDir = fileURLToPath(new URL('../.next/standalone', import.meta.url))

// A trace can bring in runtime data through a nested checkout or an older build.
// Walk the generated tree without following symlinks into the source checkout.
function pruneRuntimeData(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.name === '.agent-viewer-data') {
      rmSync(path, { recursive: true, force: true })
    } else if (entry.isDirectory()) {
      pruneRuntimeData(path)
    }
  }
}

if (!lstatSync(standaloneDir).isDirectory()) {
  throw new Error('Expected a standalone build directory at .next/standalone')
}
pruneRuntimeData(standaloneDir)

// Next leaves these out of the standalone server, and without them it serves a page with no scripts
// or styles. Copies, not links: the desktop build copies this tree as it is. On APFS they take no space.
const root = join(standaloneDir, '..', '..')
for (const [from, to] of [['.next/static', '.next/static'], ['public', 'public']]) {
  if (existsSync(join(root, from))) cpSync(join(root, from), join(standaloneDir, to), { recursive: true, force: true, mode: constants.COPYFILE_FICLONE })
}
