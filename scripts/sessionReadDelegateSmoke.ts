// Transcript reads made on the TUI's render thread are answered by its worker.
//
// Run with bun. Two hand-written Claude stores and the real transcript worker. The reads look the
// same either way, so this watches what the main isolate loads: a transcript cannot be read here
// without the Claude adapter.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

function writeSession(configDir: string, label: string): string {
  const sessionId = randomUUID()
  const project = path.join(configDir, 'projects', '-tmp-delegate-smoke')
  mkdirSync(project, { recursive: true })
  const base = { isSidechain: false, sessionId, cwd: '/tmp/delegate-smoke', userType: 'external', version: '2.1.0' }
  const user = {
    ...base,
    parentUuid: null,
    type: 'user',
    uuid: randomUUID(),
    timestamp: new Date().toISOString(),
    message: { role: 'user', content: `prompt in ${label}` },
  }
  const reply = {
    ...base,
    parentUuid: user.uuid,
    type: 'assistant',
    uuid: randomUUID(),
    timestamp: new Date().toISOString(),
    message: { id: `msg_${sessionId}`, type: 'message', role: 'assistant', model: 'smoke', content: [{ type: 'text', text: `reply in ${label}` }] },
  }
  writeFileSync(path.join(project, `${sessionId}.jsonl`), `${JSON.stringify(user)}\n${JSON.stringify(reply)}\n`)
  return sessionId
}

if (process.argv[2] !== 'child') {
  const dir = mkdtempSync(path.join(tmpdir(), 'read-delegate-'))
  const personal = path.join(dir, 'personal')
  const work = path.join(dir, 'work')
  const ids = [writeSession(personal, 'personal'), writeSession(work, 'work')]
  mkdirSync(path.join(dir, '.brumby-data'), { recursive: true })
  writeFileSync(
    path.join(dir, '.brumby-data', 'provider-instances.json'),
    JSON.stringify({
      version: 1,
      instances: [{ id: 'work', provider: 'claude', displayName: 'Work', environment: { CLAUDE_CONFIG_DIR: work } }],
    }),
  )
  const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'child', dir, ...ids], {
    stdio: 'inherit',
    env: { ...process.env, CLAUDE_CONFIG_DIR: personal },
    timeout: 60_000,
  })
  rmSync(dir, { recursive: true, force: true })
  assert.equal(child.status, 0, 'session read delegate smoke child failed')
} else {
  const [dir, personalId, workId] = process.argv.slice(3) as [string, string, string]
  const loaded: string[] = []
  type ResolveBuild = { onResolve(options: { filter: RegExp }, callback: (args: { path: string }) => undefined): void }
  const { Bun } = globalThis as unknown as { Bun: { plugin(plugin: { name: string; setup(build: ResolveBuild): void }): void } }
  Bun.plugin({
    name: 'adapter-trace',
    setup(build) {
      build.onResolve({ filter: /(claude\/adapter|adapters\/claude|claude-agent-sdk)/ }, (args) => {
        loaded.push(args.path)
        return undefined
      })
    },
  })
  process.chdir(dir)
  const reads = await import('../lib/sessionReads')
  const { withProviderInstance } = await import('../lib/providerInstances')
  const { delegateForInfo, delegateForMessages, DELEGATED_WINDOW_MAX } = await import('../lib/sessionReadDelegate')
  const { installWorkerSessionReads } = await import('../tui/opentui/workerSessionReads')
  installWorkerSessionReads()
  const window = { limit: 50, offset: 0 }
  const text = (value: unknown) => JSON.stringify(value)

  assert.match(text(await reads.listViewSessionMessageWindow(personalId, window, 'claude')), /reply in personal/)
  assert.match(text(await reads.listViewSessionMessageWindow(workId, window, 'claude', 'work')), /reply in work/, 'the named instance did not reach the worker')
  assert.match(
    text(await withProviderInstance('work', 'claude', () => reads.listViewSessionMessageWindow(workId, window, 'claude'))),
    /reply in work/,
    'the instance the call runs under did not reach the worker',
  )
  assert.equal((await reads.readViewSessionInfo(personalId, 'claude'))?.sessionId, personalId)
  assert.deepEqual(loaded, [], 'a transcript was read on the render thread')

  // A provider with live turns in this isolate is read here; Claude's file is the same from either.
  assert.ok(delegateForMessages('codex', window, false) && delegateForInfo(false))
  assert.equal(delegateForMessages('codex', window, true), null)
  assert.equal(delegateForInfo(true), null)
  assert.ok(delegateForMessages('claude', window, true))

  // A whole-archive scan does not hold the worker.
  assert.match(text(await reads.listViewSessionMessageWindow(personalId, { limit: DELEGATED_WINDOW_MAX + 1, offset: 0 }, 'claude')), /reply in personal/)
  assert.ok(loaded.length > 0, 'the trace sees no adapter load, so it proves nothing above')
  console.log('Session read delegate smoke passed (render-thread reads go to the worker, under their instance; live providers and whole scans stay)')
  process.exit(0)
}
