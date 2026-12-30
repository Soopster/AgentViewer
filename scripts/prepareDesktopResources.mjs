#!/usr/bin/env node
// Assembles the resources a packaged Tauri desktop build needs:
//   - a pruned Next.js standalone server (from `next build`'s
//     `output: 'standalone'`, plus the static/public assets it doesn't
//     trace but still needs to serve)
//   - one native program with the terminal app and the AHP host
//     (scripts/buildDesktopBinary.ts), which the app's embedded terminal page runs
//   - the web server compiled ahead of time (scripts/buildWebProgram.ts), which
//     runs on the Bun inside that program
//
// scripts/desktopResources.ts keeps all of it small.
//
// Run via `npm run desktop:prepare` (also wired into `desktop:build`).
// Idempotent: safe to re-run, always rebuilds from the current .next output.

import { WEB_PROGRAM, WEB_PROGRAM_SETTINGS } from '../bin/web-program.mjs'
import { copyTree } from './packageSafety.mjs'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildDesktopWeb } from './buildWebProgram.ts'
import { shrinkResources } from './desktopResources.ts'
import { spawnSync } from 'node:child_process'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))
const standaloneDir = path.join(repoRoot, '.next', 'standalone')
const staticDir = path.join(repoRoot, '.next', 'static')
const publicDir = path.join(repoRoot, 'public')
const resourcesDir = path.join(repoRoot, 'src-tauri', 'resources', 'next-standalone')
const binariesDir = path.join(repoRoot, 'src-tauri', 'binaries')
/** The editor's TypeScript server, which next.config.ts has the build include. src-tauri/src/lib.rs names the same file. */
const TYPESCRIPT_LSP = `node_modules/@typescript/typescript-${process.platform}-${process.arch}/lib/tsc${process.platform === 'win32' ? '.exe' : ''}`

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} exited with code ${result.status}`)
  }
}

// Tauri's externalBin naming convention: "<name>-<rustc-host-triple>[.exe]".
function rustcHostTriple() {
  const result = spawnSync('rustc', ['-vV'], { encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error('rustc -vV failed — is the Rust toolchain installed?')
  }
  const match = result.stdout.match(/^host:\s*(\S+)$/m)
  if (!match) throw new Error('could not parse rustc host triple from `rustc -vV`')
  return match[1]
}

async function main() {
  if (!existsSync(standaloneDir)) {
    throw new Error(`${standaloneDir} not found — run \`npm run build\` first (requires output: 'standalone' in next.config.ts).`)
  }

  console.log('[prepare-desktop] assembling Next.js standalone resources...')
  rmSync(resourcesDir, { recursive: true, force: true })
  mkdirSync(resourcesDir, { recursive: true })
  copyTree(standaloneDir, resourcesDir)
  copyTree(staticDir, resourcesDir, '.next/static')
  if (existsSync(publicDir)) copyTree(publicDir, resourcesDir, 'public')
  // Next includes only the parsers the server uses; the terminal app colours every language.
  copyTree(path.join(repoRoot, 'tui', 'tree-sitter-assets'), resourcesDir, 'tui/tree-sitter-assets')
  if (!existsSync(path.join(resourcesDir, TYPESCRIPT_LSP))) throw new Error(`The build did not include ${TYPESCRIPT_LSP}`)
  // The one compiled for `brumby web` holds a Bun of its own.
  for (const name of [WEB_PROGRAM, WEB_PROGRAM_SETTINGS]) rmSync(path.join(resourcesDir, name), { force: true })
  await shrinkResources(resourcesDir)

  console.log('[prepare-desktop] compiling the terminal app and AHP host...')
  // What an earlier build left here would otherwise stay for good.
  rmSync(binariesDir, { recursive: true, force: true })
  mkdirSync(binariesDir, { recursive: true })
  const program = path.join(binariesDir, `brumby-tui-${rustcHostTriple()}${process.platform === 'win32' ? '.exe' : ''}`)
  run('bun', ['scripts/buildDesktopBinary.ts', program, resourcesDir], { cwd: repoRoot })

  console.log('[prepare-desktop] compiling the web server...')
  await buildDesktopWeb(resourcesDir, program)
  run(process.execPath, ['scripts/checkPackage.mjs', 'desktop'], { cwd: repoRoot })

  console.log(`[prepare-desktop] done. resources: ${resourcesDir}`)
  console.log(`[prepare-desktop] done. program:   ${program}`)
}

await main()
