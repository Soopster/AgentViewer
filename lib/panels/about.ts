// Which Brumby is running: version, commit and where it keeps its data.
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { appRoot } from '../appRoot'
import { archiveDirectory } from '../archive/store'
import type { PanelModule, PanelRow } from './types'

// Scoped: the plain `brumby` on npm is another project.
const PACKAGE_NAME = '@soopster/brumby'

const run = promisify(execFile)

export const about: PanelModule = {
  async read() {
    const root = appRoot()
    const pkg = await readFile(path.join(root, 'package.json'), 'utf8')
      .then((text) => JSON.parse(text) as { name?: string; version?: string })
      .catch(() => null)
    // An installed copy has no repository; the version alone identifies it.
    const git =
      pkg?.name === PACKAGE_NAME
        ? await run('git', ['-C', root, 'log', '-1', '--format=%h%x09%cs'])
            .then(({ stdout }) => stdout.trim().split('\t'))
            .catch(() => [])
        : []
    const rows: PanelRow[] = [
      { id: 'version', label: 'Version', right: pkg?.name === PACKAGE_NAME ? (pkg.version ?? 'unknown') : 'unknown' },
      ...(git[0]
        ? [
            { id: 'commit', label: 'Commit', right: git[0] },
            { id: 'date', label: 'Commit date', right: git[1] ?? '' },
          ]
        : []),
      { id: 'runtime', label: 'Runtime', right: process.versions.bun ? `Bun ${process.versions.bun}` : `Node ${process.versions.node}` },
      { id: 'archive', label: 'Report archive', detail: archiveDirectory() },
    ]
    return { title: 'About Brumby', note: 'One home for all your coding agents.', rows, actions: [] }
  },
  async act() {
    throw new Error('Nothing to do here.')
  },
}
