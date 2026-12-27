import { execFileSync } from 'node:child_process'
import { lstatSync, readdirSync } from 'node:fs'
import { checkTree, privatePath } from './packageSafety.mjs'

if (process.argv[2] === 'desktop') {
  // Tauri bundles the entire frontendDist in addition to the web server.
  const ui = 'src-tauri-ui'
  if (!lstatSync(ui).isDirectory() || readdirSync(ui).length !== 1 || !lstatSync(ui + '/index.html').isFile()) {
    throw new Error('Desktop frontend must contain only index.html')
  }
  checkTree('src-tauri/resources/next-standalone')
  console.log('Desktop resources passed packaging checks')
} else {
  // Inspect npm's actual selection, including any nested ignore rules.
  // Disable lifecycle hooks on the inner invocation to prevent recursion.
  const options = { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }
  const [pack] = JSON.parse(execFileSync(process.execPath, [
    process.env.npm_execpath, 'pack', '--dry-run', '--ignore-scripts', '--json', '--offline', '--no-update-notifier',
  ], options))
  const files = new Set(pack.files.map(entry => entry.path))
  const required = ['app/.well-known/agent-card.json/route.ts', 'channels/.mcp.json',
    '.agents/skills/coordinate-agents/SKILL.md', 'bin/agent-viewer.mjs']
  for (const path of required) {
    if (!files.has(path)) throw new Error('Required npm file missing: ' + path)
  }
  for (const path of files) {
    if (privatePath(path, true)) throw new Error('Private npm path: ' + path)
  }
  console.error('Checked ' + files.size + ' npm package paths')
}
