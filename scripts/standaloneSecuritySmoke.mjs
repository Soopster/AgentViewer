// Exercise the real packaging step in a disposable checkout, including a
// linked directory outside the bundle. No live application data is touched.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'brumby-package-'))
try {
  const script = join(root, 'scripts/finishStandaloneBuild.mjs')
  const bundle = join(root, '.next/standalone')
  const fixture = (path) => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, 'fixture')
  }
  mkdirSync(dirname(script))
  copyFileSync(new URL('./finishStandaloneBuild.mjs', import.meta.url), script)
  copyFileSync(new URL('./packageSafety.mjs', import.meta.url), join(root, 'scripts/packageSafety.mjs'))
  mkdirSync(join(root, 'bin'))
  copyFileSync(new URL('../bin/web-program.mjs', import.meta.url), join(root, 'bin/web-program.mjs'))
  const excluded = [
    '.git/config',
    '.claude/settings.json',
    '.env.local',
    'src-tauri/target/debug/app',
    'tui/opentui/.brumby-data/remote-access.json',
    'channels/.claude/settings.local.json',
    'lib/.npmrc',
    'lib/.codex/config.toml',
    'lib/.unknown/secret',
    'app/.brumby/memory.md',
    'public/.env',
    'public/.ssh/id_rsa',
    'lib/linked',
    'public/linked',
    'unrelated/notes.md',
  ]
  for (const name of excluded.filter((name) => !name.endsWith('/linked'))) fixture(join(bundle, name))
  fixture(join(root, 'public/.env'))
  fixture(join(root, 'public/.ssh/id_rsa'))
  fixture(join(bundle, 'node_modules/sdk/index.js'))
  writeFileSync(join(bundle, 'server.js'), 'process.chdir(__dirname)\n')
  mkdirSync(join(bundle, '.next/node_modules'), { recursive: true })
  symlinkSync('../../node_modules/sdk', join(bundle, '.next/node_modules/sdk-hash'), 'dir')
  fixture(join(root, '.next/static/chunks/page.js'))
  fixture(join(root, 'outside/.git/config'))
  symlinkSync(join(root, 'outside'), join(bundle, 'lib/linked'), 'junction')
  symlinkSync(join(root, 'outside'), join(root, 'public/linked'), 'junction')
  execFileSync(process.execPath, [script], { cwd: root })
  execFileSync(process.execPath, [script], { cwd: root })
  assert.equal(readFileSync(join(bundle, 'server.js'), 'utf8').match(/process\.chdir\(/g).length, 1)
  assert.match(readFileSync(join(bundle, 'server.js'), 'utf8'), /chdir\(process\.env\.BRUMBY_LAUNCH_DIR/, 'data is kept where the server is started')
  for (const name of excluded) assert.ok(!existsSync(join(bundle, name)), name)
  assert.ok(existsSync(join(bundle, '.next/static/chunks/page.js')))
  assert.ok(existsSync(join(root, 'outside/.git/config')))
  const { checkTree, copyTree } = await import(new URL('./packageSafety.mjs', pathToFileURL(script)))
  const desktop = join(root, 'desktop')
  fixture(join(bundle, 'lib/.brumby-data/machines.json'))
  fixture(join(bundle, 'node_modules/sdk/.claude/settings.json'))
  fixture(join(bundle, 'node_modules/sdk/.private/secret'))
  assert.throws(() => checkTree(bundle, { aliases: true }), /Unsafe package path/)
  copyTree(bundle, desktop)
  checkTree(desktop)
  assert.ok(existsSync(join(desktop, '.next/node_modules/sdk-hash/index.js')))
  assert.ok(!existsSync(join(desktop, '.next/node_modules/sdk-hash/.claude')))
  assert.ok(!existsSync(join(desktop, '.next/node_modules/sdk-hash/.private')))
  assert.ok(!existsSync(join(desktop, 'lib/.brumby-data')))
  // Pin npm's glob ordering against real nested files. The intended hidden
  // metadata must survive the general exclusions.
  copyFileSync(new URL('../package.json', import.meta.url), join(root, 'package.json'))
  const required = ['channels/.mcp.json', 'app/.well-known/agent-card.json/route.ts', '.agents/skills/coordinate-agents/SKILL.md', 'bin/brumby.mjs']
  for (const name of [...excluded, ...required]) {
    if (!name.endsWith('/linked')) fixture(join(root, name))
  }
  const [manifest] = JSON.parse(
    execFileSync('npm', ['pack', '--dry-run', '--ignore-scripts', '--offline', '--json', '--cache', join(root, 'cache')], { cwd: root, encoding: 'utf8' }),
  )
  const files = new Set(manifest.files.map((file) => file.path))
  for (const name of required) assert.ok(files.has(name), name)
  for (const name of excluded) assert.ok(!files.has(name), name)
  console.log('Standalone, desktop and npm packaging exclude private workspace data')
} finally {
  rmSync(root, { recursive: true, force: true })
}
