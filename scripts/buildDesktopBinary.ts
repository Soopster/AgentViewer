// Compiles bin/brumby-desktop.ts and every TUI worker into the program the desktop app ships, then
// starts each worker in it once. `bun scripts/buildDesktopBinary.ts <outfile> <resources>`
//
// Unlike the executable of scripts/buildTuiBundle.ts it runs on other machines, so no path of this
// one may be written into it.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { portablePlugin, tuiWorkerPaths } from './buildTuiBundle'

const outfile = path.resolve(process.argv[2] ?? '')
const resources = path.resolve(process.argv[3] ?? '')
if (!process.argv[2] || !process.argv[3]) throw new Error('Say where to write the program, and where the files it reads are')
process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'))
const workers = tuiWorkerPaths()
const bun = (globalThis as unknown as { Bun: { build(options: unknown): Promise<{ success: boolean; logs: unknown[] }> } }).Bun
const result = await bun.build({
  entrypoints: ['bin/brumby-desktop.ts', ...workers.map((worker) => `${worker}.ts`)],
  // Keeps each worker at its repository path, where tui/opentui/workerUrl.ts looks for it.
  root: '.',
  target: 'bun',
  format: 'esm',
  // Without it every worker carries its own copy of the code it shares: 298MB instead of 188MB.
  splitting: true,
  minify: true,
  compile: { outfile },
  // Playwright's optional BiDi adapter is not used by the Chromium preview.
  external: ['chromium-bidi', 'chromium-bidi/*'],
  plugins: [portablePlugin],
})
if (!result.success) throw new Error(result.logs.map(String).join('\n'))
// The system also checks a new program the first time it runs, which takes seconds: better here than at a launch.
const run = spawnSync(outfile, [], {
  cwd: resources,
  encoding: 'utf8',
  timeout: 60_000,
  env: { ...process.env, BRUMBY_TUI_SELF_TEST: workers.join(), BRUMBY_TUI_SELF_TEST_COLOURS: '1' },
})
if (run.status !== 0) throw new Error(`The program does not start:\n${run.stderr || run.error}`)
console.log(`[desktop] ${path.basename(outfile)}: ${workers.length} workers start and code is coloured`)
