import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// Terminal scripting may forward function keys to a subprocess. The TUI
// itself must remain usable on keyboards where the OS owns the function row.
const offenders: string[] = []
for (const root of ['tui/opentui', 'plugins']) {
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file) || /Smoke\.tsx?$/.test(file) || file === 'terminalControl.ts') continue
    if (root === 'plugins' && file.split(/[\\/]/)[1] !== 'tui' && !file.endsWith('manifest.ts')) continue
    const source = readFileSync(join(root, file), 'utf8')
    if (/\bF(?:[1-9]|1\d|2[0-4])\b|['"]f(?:[1-9]|1\d|2[0-4])['"]|\.name\.match\(\/\^f\(/.test(source)) offenders.push(file)
  }
}
assert.deepEqual(offenders, [], 'Use shortcuts accessible without the function row')
