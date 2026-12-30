import assert from 'node:assert/strict'
import path from 'node:path'
import * as fc from 'fast-check'
import { lockPathsOverlap } from '../lib/coordinatorLockPaths'
import { rule } from './properties'

const name = fc.constantFrom('a', 'b', 'ab', 'abc', 'a.ts', 'ab.ts')
const file = fc.array(name, { minLength: 1, maxLength: 3 }).map((parts) => parts.join('/'))
const part = fc.oneof(name, fc.constantFrom('*', '**', 'a*', '*.ts', 'a?', '[ab]', '{a,b}', 'ab*.ts'))
const glob = fc.array(part, { minLength: 1, maxLength: 3 }).map((parts) => parts.join('/'))
/** Ways the same path is written. */
const written = (value: string) =>
  fc.constantFrom(value, `./${value}`, `/${value}`, `${value}/`, value.replaceAll('/', '//'), value.replaceAll('/', '\\'), `x/../${value}`, ` ${value} `)

await rule('a lock meets itself, however it is written', [file.chain((value) => fc.tuple(written(value), written(value)))], ([a, b]) =>
  assert.ok(lockPathsOverlap(a, b), `${a} | ${b}`),
)
await rule('who asks first does not matter', [glob, glob], (a, b) => assert.equal(lockPathsOverlap(a, b), lockPathsOverlap(b, a)))
await rule(
  'a folder holds all in it',
  [
    file.chain((folder) =>
      fc.tuple(
        written(folder),
        file.map((inside) => `${folder}/${inside}`),
      ),
    ),
  ],
  ([folder, inside]) => assert.ok(lockPathsOverlap(folder, inside), `${folder} | ${inside}`),
)
await rule(
  'a glob holds every file it matches, and what is in a folder it matches',
  [glob, file, fc.option(name, { nil: undefined })],
  (pattern, target, inside) => {
    if (!path.matchesGlob(target, pattern)) return
    assert.ok(lockPathsOverlap(pattern, inside ? `${target}/${inside}` : target), `${pattern} | ${target} ${inside ?? ''}`)
  },
  3000,
)
await rule(
  'two globs that match one file meet',
  [glob, glob, file],
  (a, b, target) => {
    if (path.matchesGlob(target, a) && path.matchesGlob(target, b)) assert.ok(lockPathsOverlap(a, b), `${a} | ${b} both match ${target}`)
  },
  3000,
)
await rule('different files do not meet', [file, file], (a, b) => {
  if (a !== b && !a.startsWith(`${b}/`) && !b.startsWith(`${a}/`)) assert.ok(!lockPathsOverlap(a, b))
})
// Refused only where there is a reason to: a wildcard for one character is one character.
for (const [pattern, target, meets] of [
  ['src/a?.ts', 'src/ab.ts', true],
  ['src/a?.ts', 'src/abc.ts', false],
  ['src/[ab].ts', 'src/a.ts', true],
  ['src/[ab].ts', 'src/abc.ts', false],
  ['src/*.ts', 'src/a.md', false],
  ['docs/*.md', 'src/*.md', false],
  ['app/[id]/page.tsx', 'app/[id]/page.tsx', true],
] as const)
  assert.equal(lockPathsOverlap(pattern, target), meets, `${pattern} | ${target}`)
console.log('Coordinator lock paths: every rule holds')
