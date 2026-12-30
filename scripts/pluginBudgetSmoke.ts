// What plugins cost the real terminal app: the built program is run with every plugin on and with every plugin off,
// side by side, walked down a session list and left alone. A new plugin is covered by being in the catalog.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { tuiEngineEnv, tuiEntrypoint } from '../bin/tui-bundle.mjs'
import { withTuiAllocatorEnv } from '../lib/tuiAllocatorEnv.mjs'
import { killProcessTree } from '../lib/processTree.mjs'
import { PLUGIN_MANIFESTS } from '../lib/plugins/catalog'
import type { PluginManifest } from '../lib/plugins/types'
import { PLUGIN_SETTINGS_VERSION } from '../lib/plugins/enablement'

if (process.platform !== 'darwin') {
  console.log('SKIP plugin budget: reads the memory of other processes the macOS way')
  process.exit(0)
}

/** MB, all plugins together over none. Measured: the app 0-3, the whole tree at rest 0. The rest is what two runs of one build differ by. */
const APP_MB = 6,
  REST_MB = 10
const STEPS = 20
const OPT_INS = (PLUGIN_MANIFESTS as readonly PluginManifest[]).filter((plugin) => plugin.enabledByDefault === false).map((plugin) => plugin.id)

type Terminal = { write(text: string): void }
type Child = { pid: number; terminal: Terminal; exitCode: number | null }
const { Bun } = globalThis as unknown as { Bun: { spawn(command: string[], options: object): Child } }
// @ts-expect-error -- Bun-only module
const { dlopen } = (await import('bun:ffi')) as { dlopen(library: string, symbols: object): { symbols: Record<string, (...args: unknown[]) => number> } }
const { symbols } = dlopen('/usr/lib/libproc.dylib', { proc_pid_rusage: { args: ['i32', 'i32', 'ptr'], returns: 'i32' } })
const usage = new BigUint64Array(64)
const footprint = (pid: number) => (symbols.proc_pid_rusage!(pid, 4, usage) === 0 ? Number(usage[9]) / 1024 ** 2 : 0)
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const bun = { command: process.execPath, args: [] as string[] }
const entry = tuiEntrypoint(bun)
assert(!entry.endsWith('.tsx'), 'the program was not built')
const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'plugin-budget-')))

function descendants(root: number): { pid: number; command: string }[] {
  const rows = execFileSync('/bin/ps', ['axeww', '-o', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 ** 2 })
    .split('\n')
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
    .filter((match) => match !== null)
  const found: { pid: number; command: string }[] = []
  for (const parents = [root]; parents.length;) {
    const parent = parents.pop()!
    for (const [, pid, ppid, command] of rows)
      if (Number(ppid) === parent) {
        found.push({ pid: Number(pid), command: command! })
        parents.push(Number(pid))
      }
  }
  return found
}

function prepare(name: string, disabled: string[]) {
  const base = path.join(scratch, name),
    project = path.join(base, 'project')
  mkdirSync(project, { recursive: true })
  execFileSync('git', ['init', '-q', project])
  const settings = path.join(base, 'plugins.json')
  writeFileSync(settings, JSON.stringify({ version: PLUGIN_SETTINGS_VERSION, disabled, enabledOptIns: disabled.length ? [] : OPT_INS }))
  const sessions = path.join(base, 'claude', 'projects', project.replace(/[^A-Za-z0-9]/g, '-'))
  mkdirSync(sessions, { recursive: true })
  for (let session = 0; session < STEPS + 5; session++) {
    const sessionId = `00000000-0000-4000-8000-${String(session).padStart(12, '0')}`
    let parentUuid: string | null = null
    const rows = Array.from({ length: 40 }, (_, row) => {
      const uuid = `00000000-0000-4000-9000-${String(session * 1000 + row).padStart(12, '0')}`
      const role = row % 2 ? 'assistant' : 'user'
      const text = `Session ${session}, message ${row}. ${'Some words of a conversation. '.repeat(20)}`
      const entry = {
        type: role,
        uuid,
        parentUuid,
        sessionId,
        cwd: project,
        isSidechain: false,
        userType: 'external',
        version: '2.0.0',
        timestamp: new Date(Date.UTC(2026, 0, 1, session, row)).toISOString(),
        message:
          role === 'user'
            ? { role, content: text }
            : {
                id: `msg_${uuid}`,
                type: 'message',
                role,
                model: 'claude',
                content: [{ type: 'text', text }],
                stop_reason: 'end_turn',
                usage: { input_tokens: 1, output_tokens: 1 },
              },
      }
      parentUuid = uuid
      return JSON.stringify(entry)
    })
    writeFileSync(path.join(sessions, `${sessionId}.jsonl`), `${rows.join('\n')}\n`)
  }
  return { base, project, settings }
}

async function run(name: string, disabled: string[]) {
  const { base, project, settings } = prepare(name, disabled)
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(CLAUDE|ANTHROPIC|BRUMBY|NODE_ENV)/.test(key)))
  let screen = ''
  const child = Bun.spawn([entry], {
    cwd: project,
    env: {
      ...withTuiAllocatorEnv(clean, tuiEngineEnv(entry, bun)),
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      CLAUDE_CONFIG_DIR: path.join(base, 'claude'),
      BRUMBY_PLUGIN_SETTINGS: settings,
    },
    terminal: {
      cols: 200,
      rows: 60,
      data: (_: unknown, data: Uint8Array) => {
        screen = (screen + Buffer.from(data).toString()).slice(-200_000)
      },
    },
  })
  try {
    await sleep(4_000)
    child.terminal.write('\r')
    await sleep(4_000)
    assert.equal(child.exitCode, null, `the app ended (${name}): ${screen.slice(-500)}`)
    assert(/Session \d+, message/.test(screen), `no session was listed (${name})`)
    let app = 0
    for (let step = 0; step < STEPS; step++) {
      child.terminal.write(`\x1b[<0;12;${13 + step}M`)
      await sleep(30)
      child.terminal.write(`\x1b[<0;12;${13 + step}m`)
      for (let part = 0; part < 10; part++) {
        await sleep(40)
        app = Math.max(app, footprint(child.pid))
      }
    }
    // Longer than the wait in a repository without a plugin and the time an unused process is kept.
    await sleep(14_000)
    const rest: number[] = []
    let awake = 0
    for (let part = 0; part < 12; part++) {
      const helpers = descendants(child.pid)
      if (helpers.some((helper) => helper.command.includes('BRUMBY_TUI_WORKER_PROCESS=1'))) awake++
      rest.push(footprint(child.pid) + helpers.reduce((sum, helper) => sum + footprint(helper.pid), 0))
      await sleep(1_000)
    }
    return { app, rest: rest.sort((a, b) => a - b)[6]!, awake }
  } finally {
    killProcessTree(child as never, 'SIGKILL')
  }
}

try {
  const [on, off] = await Promise.all([
    run('on', []),
    run(
      'off',
      PLUGIN_MANIFESTS.map((plugin) => plugin.id),
    ),
  ])
  const line = (value: typeof on) =>
    `app at most ${value.app.toFixed(0)}MB, everything at rest ${value.rest.toFixed(0)}MB, plugin process awake ${value.awake}/12s`
  console.log(`plugins on:  ${line(on)}\nplugins off: ${line(off)}`)
  assert(on.awake <= 3, 'a plugin keeps the plugin process alive while nobody does anything: read with useBackgroundRead, and less often')
  assert(
    on.app - off.app <= APP_MB,
    `plugins add ${(on.app - off.app).toFixed(1)}MB to the app: their data belongs in a service (docs/notes/plugin-architecture.md)`,
  )
  assert(on.rest - off.rest <= REST_MB, `plugins hold ${(on.rest - off.rest).toFixed(1)}MB at rest`)
} finally {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5 })
}
console.log(`plugin budget smoke passed (${PLUGIN_MANIFESTS.length} plugins)`)
process.exit(0)
