// Whether a change finds the smokes that can notice it: through imports, a path given to a worker, and `@/`.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { smokesReaching } from './smokeImports'

const root = mkdtempSync(path.join(tmpdir(), 'smoke-imports-'))
try {
  const files = {
    'lib/base.ts': 'export const base = 1',
    'lib/middle.ts': "import { base } from './base'\nexport { base }",
    'lib/heavyWorker.ts': "import './base'",
    'lib/panel/index.ts': "export * from '@/lib/middle'",
    'lib/alone.ts': 'export {}',
    'scripts/nearSmoke.ts': "import '../lib/base'",
    'scripts/farSmoke.ts': "import '../lib/panel'",
    'scripts/workerSmoke.ts': "new Worker(new URL('../lib/heavyWorker.ts', import.meta.url))",
    'scripts/startedSmoke.mjs': "run('lib/middle.ts')",
    'scripts/otherSmoke.ts': "import '../lib/alone'",
  }
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  const smokes = Object.keys(files).filter((file) => file.includes('Smoke.'))
  assert.deepEqual(smokesReaching(root, smokes, ['lib/base.ts']), [
    { file: 'scripts/nearSmoke.ts', steps: 1 },
    { file: 'scripts/startedSmoke.mjs', steps: 2 },
    { file: 'scripts/workerSmoke.ts', steps: 2 },
    { file: 'scripts/farSmoke.ts', steps: 3 },
  ])
  assert.deepEqual(smokesReaching(root, smokes, ['scripts/otherSmoke.ts']), [{ file: 'scripts/otherSmoke.ts', steps: 0 }], 'a changed smoke runs itself')
  assert.deepEqual(smokesReaching(root, smokes, ['README.md']), [])
} finally {
  rmSync(root, { recursive: true, force: true })
}
console.log('smoke imports smoke passed')
