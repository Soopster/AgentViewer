#!/usr/bin/env node
// Copies EveryInc/compound-engineering-plugin (MIT) skills into plugins/compound-engineering/vendor,
// without their scripts: what Brumby needs of those is lib/compound. File contents are not
// changed. Rerun against a fresh clone to update: node scripts/vendorCompoundEngineering.mjs <clone>
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SKILLS = [
  'ideate',
  'strategy',
  'brainstorm',
  'plan',
  'work',
  'code-review',
  'doc-review',
  'compound',
  'debug',
  'simplify-code',
  'commit',
  'commit-push-pr',
  'resolve-pr-feedback',
  'worktree',
  'pov',
  'explain',
  'prototype',
  'bakeoff',
  'handoff',
  'help',
  'noslop',
].map((name) => `ce-${name}`)

const clone = process.argv[2]
if (!clone || !existsSync(path.join(clone, 'skills', 'ce-plan', 'SKILL.md'))) {
  console.error('usage: node scripts/vendorCompoundEngineering.mjs <path-to-compound-engineering-clone>')
  process.exit(2)
}
const target = fileURLToPath(new URL('../plugins/compound-engineering/vendor', import.meta.url))
rmSync(target, { recursive: true, force: true })
let files = 0
// No symlinks: one could make the app serve a file from outside the pack. No scripts/ either.
const copy = (from, to) => {
  const info = lstatSync(from)
  if (info.isDirectory()) {
    if (path.basename(from) === 'scripts') return
    for (const name of readdirSync(from)) copy(path.join(from, name), path.join(to, name))
  } else if (info.isFile()) {
    mkdirSync(path.dirname(to), { recursive: true })
    copyFileSync(from, to)
    files += 1
  }
}
for (const skill of SKILLS) {
  const from = path.join(clone, 'skills', skill)
  if (!existsSync(path.join(from, 'SKILL.md'))) {
    console.error(`upstream no longer ships ${skill}`)
    process.exit(1)
  }
  copy(from, path.join(target, 'skills', skill))
}
copy(path.join(clone, 'LICENSE'), path.join(target, 'LICENSE'))
const commit = execFileSync('git', ['-C', clone, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const version = JSON.parse(readFileSync(path.join(clone, '.claude-plugin', 'plugin.json'), 'utf8')).version ?? 'unknown'
writeFileSync(
  path.join(target, 'VENDOR.json'),
  `${JSON.stringify({ source: 'https://github.com/EveryInc/compound-engineering-plugin', commit, version }, null, 2)}\n`,
)
console.log(`Vendored ${SKILLS.length} skills (${files} files, ${version}) at ${commit.slice(0, 12)}`)
