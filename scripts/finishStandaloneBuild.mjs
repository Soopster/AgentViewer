import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkTree, copyTree } from './packageSafety.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const standalone = join(root, '.next/standalone')
// Remove links and private traces before copying into any destination.
checkTree(standalone, { prune: true, aliases: true })
for (const prefix of ['.next/static', 'public']) {
  const source = join(root, prefix)
  if (existsSync(source)) copyTree(source, standalone, prefix)
}
checkTree(standalone, { aliases: true })
