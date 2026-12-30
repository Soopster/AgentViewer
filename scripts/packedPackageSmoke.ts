// The desktop app's compressed packages: unpacked once, whole, by however many ask at the same time.
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { unpackedPackage } from '../lib/packedPackage'
import { packPackage } from './desktopResources'

const root = mkdtempSync(path.join(tmpdir(), 'packed-'))
const source = path.join(root, 'node_modules', '@a', 'tool')
const large = 'program '.repeat(50_000)
const write = (contents: string) => {
  rmSync(source, { recursive: true, force: true })
  mkdirSync(path.join(source, 'bin'), { recursive: true })
  writeFileSync(path.join(source, 'package.json'), '{}')
  writeFileSync(path.join(source, 'bin', 'tool'), contents)
  chmodSync(path.join(source, 'bin', 'tool'), 0o755)
}
try {
  assert.equal(await unpackedPackage('@a/tool', root), null, 'a package that is not there')
  write(large)
  assert.equal(await unpackedPackage('@a/tool', root), null, 'a package that is not packed is used as it is')

  packPackage(source)
  assert.deepEqual(readdirSync(path.join(source, 'bin')), ['tool.zst'])
  const [first, second] = await Promise.all([unpackedPackage('@a/tool', root), unpackedPackage('@a/tool', root)])
  assert.ok(first && first === second)
  assert.equal(readFileSync(path.join(first, 'bin', 'tool'), 'utf8'), large)
  if (process.platform !== 'win32') assert.equal(statSync(path.join(first, 'bin', 'tool')).mode & 0o777, 0o755, 'it can still be run')

  write(`${large}2`)
  packPackage(source)
  const next = await unpackedPackage('@a/tool', root)
  assert.ok(next && next !== first)
  assert.ok(!existsSync(first), 'the earlier version stays for good')
  assert.deepEqual(readdirSync(path.dirname(next)), [path.basename(next)], 'something half done was left')
  console.log('packed package smoke passed')
} finally {
  rmSync(root, { recursive: true, force: true })
}
