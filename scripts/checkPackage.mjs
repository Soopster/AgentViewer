import { execFileSync } from 'node:child_process'
import { closeSync, lstatSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  // Inspect npm's actual selection, including any nested ignore rules. The package is published with npm:
  // `bun pm pack` leaves out files under a dot folder even where "files" names them.
  // Disable lifecycle hooks on the inner invocation to prevent recursion.
  // Its answer goes to a file: Bun gives a child a socket on Linux, and npm exits before a long answer is through it.
  const directory = mkdtempSync(join(tmpdir(), 'check-package-'))
  const answer = join(directory, 'pack.json')
  const output = openSync(answer, 'w')
  let pack
  try {
    execFileSync('npm', ['pack', '--dry-run', '--ignore-scripts', '--json', '--offline', '--no-update-notifier'], { stdio: ['ignore', output, 'inherit'] })
    ;[pack] = JSON.parse(readFileSync(answer, 'utf8'))
  } finally {
    closeSync(output)
    rmSync(directory, { recursive: true, force: true })
  }
  const files = new Set(pack.files.map((entry) => entry.path))
  const required = ['app/.well-known/agent-card.json/route.ts', 'channels/.mcp.json', '.agents/skills/coordinate-agents/SKILL.md', 'bin/brumby.mjs']
  for (const path of required) {
    if (!files.has(path)) throw new Error('Required npm file missing: ' + path)
  }
  for (const path of files) {
    if (privatePath(path, true)) throw new Error('Private npm path: ' + path)
  }
  console.error('Checked ' + files.size + ' npm package paths')
}
