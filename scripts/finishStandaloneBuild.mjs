import { existsSync, readFileSync, writeFileSync } from 'node:fs'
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
// Next's server goes to its own folder, where the next build would replace the data kept there.
const serverFile = join(standalone, 'server.js')
const server = readFileSync(serverFile, 'utf8')
const ownFolder = 'process.chdir(__dirname)'
if (server.includes(ownFolder)) {
  writeFileSync(
    serverFile,
    server.replace(
      ownFolder,
      `if (process.env.BRUMBY_LAUNCH_DIR) process.env.BRUMBY_ROOT = __dirname
process.chdir(process.env.BRUMBY_LAUNCH_DIR || __dirname)
delete process.env.BRUMBY_LAUNCH_DIR`,
    ),
  )
} else if (!server.includes('BRUMBY_LAUNCH_DIR')) throw new Error("Next's server.js no longer changes folder as it did")
checkTree(standalone, { aliases: true })
