#!/usr/bin/env node
// Copies github/spec-kit (MIT) command prompts and artifact templates into plugins/spec-kit/vendor.
// File contents are not changed. Rerun against a fresh clone to update: node scripts/vendorSpecKit.mjs <clone>
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const clone = process.argv[2]
if (!clone || !existsSync(path.join(clone, 'templates', 'commands', 'specify.md'))) {
  console.error('usage: node scripts/vendorSpecKit.mjs <path-to-spec-kit-clone>')
  process.exit(2)
}
const target = fileURLToPath(new URL('../plugins/spec-kit/vendor', import.meta.url))
rmSync(target, { recursive: true, force: true })
// No symlinks: one could make the app serve a file from outside the pack.
const copy = (from, to) => {
  if (!lstatSync(from).isFile()) return false
  copyFileSync(from, to)
  return true
}
const copyMarkdown = (from, to) => {
  mkdirSync(to, { recursive: true })
  return readdirSync(from)
    .filter((name) => name.endsWith('.md'))
    .filter((name) => copy(path.join(from, name), path.join(to, name))).length
}
const commands = copyMarkdown(path.join(clone, 'templates', 'commands'), path.join(target, 'commands'))
const templates = copyMarkdown(path.join(clone, 'templates'), path.join(target, 'templates'))
copy(path.join(clone, 'LICENSE'), path.join(target, 'LICENSE'))
const commit = execFileSync('git', ['-C', clone, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const version = readFileSync(path.join(clone, 'pyproject.toml'), 'utf8').match(/^version\s*=\s*"([^"]+)"/m)?.[1] ?? 'unknown'
writeFileSync(path.join(target, 'VENDOR.json'), `${JSON.stringify({ source: 'https://github.com/github/spec-kit', commit, version }, null, 2)}\n`)
console.log(`Vendored ${commands} commands and ${templates} templates (${version}) at ${commit.slice(0, 12)}`)
