import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, realpathSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
// @ts-expect-error App type environment excludes Bun
import { mock } from 'bun:test'
import type { ModelRun } from '../lib/plugins/modelRuns'

const old = process.cwd()
const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'brumby-model-run-')))
const root = path.join(dir, 'repo')
const data = path.join(dir, '.brumby-data')
mkdirSync(root)
mkdirSync(data)
process.chdir(dir)
process.env.BRUMBY_PLUGIN_SETTINGS = path.join(data, 'settings.json')
process.env.BRUMBY_PLUGINS_DIR = path.join(dir, 'plugins')
writeFileSync(
  path.join(data, 'provider-instances.json'),
  JSON.stringify({ version: 1, instances: [{ provider: 'codex', id: 'work', displayName: 'Work', environment: { TEST: 'private-config' } }] }),
)
function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}
try {
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'config', 'user.email', 'test@example.com')
  git(root, 'config', 'user.name', 'Test')
  git(root, 'config', 'commit.gpgsign', 'false')
  writeFileSync(path.join(root, 'file'), 'base\n')
  git(root, 'add', 'file')
  git(root, 'commit', '-qm', 'base')
  const { currentProviderInstanceId } = await import('../lib/providerInstances')
  const seen = new Map<string, string>()
  mock.module('../lib/sessionBackend', () => ({
    createNewViewSession: async (options: object) => ({ ...options, sessionId: 'temp', isPending: true }),
    streamViewSessionTurn: async ({ body }: { body: { cwd: string; model: string; message: string; providerInstanceId: string } }) => {
      const { cwd, model } = body
      assert.equal(currentProviderInstanceId('codex'), body.providerInstanceId)
      assert.equal(body.message, 'Try the same task')
      assert.equal(git(cwd, 'rev-parse', 'HEAD'), git(root, 'rev-parse', 'HEAD'))
      seen.set(model, cwd)
      for (let n = 0; n < 200 && seen.size < 3; n++) await new Promise((r) => setTimeout(r, 10))
      assert.equal(seen.size, 3)
      writeFileSync(path.join(cwd, 'file'), model + '\n')
      writeFileSync(path.join(cwd, 'extra file'), 'hello\n')
      if (model === 'first') {
        git(cwd, 'add', 'file')
        git(cwd, 'commit', '-qm', 'agent')
      }
      return new Response(
        'event: session\ndata: {"sessionId":"real-' + model + '"}\n\n' + (model === 'bad' ? 'event: error\ndata: {"error":"unavailable"}\n\n' : ''),
      )
    },
  }))
  mock.module('../lib/adapters/registry', () => ({
    getSessionAdapter: async () => ({
      readAllMessages: async () => ({ messages: [{ type: 'assistant', message: { content: 'All done' } }] }),
    }),
  }))
  const { modelRuns } = await import('../lib/modelRuns/service')
  const choices = ['first', 'other', 'bad'].map((model, i) => ({ account: i === 1 ? 'work' : 'codex', model }))
  const request = { action: 'start' as const, prompt: 'Try the same task', choices }
  await assert.rejects(modelRuns(root, { ...request, choices: [choices[0], choices[0]] }), /distinct/)
  const created = await modelRuns(root, request)
  let run: ModelRun = created.run!
  for (let n = 0; n < 300 && !run.settled; n++) {
    await new Promise((r) => setTimeout(r, 25))
    const { board } = await modelRuns(root, { action: 'list' })
    assert.ok(!JSON.stringify(board).includes('private-config'))
    run = board!.runs[0]
  }
  assert.ok(run.settled)
  assert.deepEqual(
    run.candidates.map((c) => c.error),
    [undefined, undefined, 'unavailable'],
  )
  assert.deepEqual(
    run.candidates.map((c) => c.status),
    ['complete', 'complete', 'failed'],
  )
  assert.equal(new Set(seen.values()).size, 3)
  assert.equal(run.candidates[0].answer, 'All done')
  assert.equal(run.candidates[1].sessionId, 'real-other')
  const review = (await modelRuns(root, { action: 'review', id: run.id, index: 0 })).review!
  assert.equal(review.files, 2)
  assert.match(review.diff, /extra file/)
  const stage = { action: 'stage' as const, id: run.id, index: 0, revision: review.revision }
  const file = path.join(seen.get('first')!, 'file')
  writeFileSync(file, 'changed')
  await assert.rejects(modelRuns(root, stage), /Review/)
  writeFileSync(file, 'first\n')
  writeFileSync(path.join(root, 'unrelated'), 'mine')
  await assert.rejects(modelRuns(root, stage), /clean/)
  unlinkSync(path.join(root, 'unrelated'))
  await assert.rejects(modelRuns(root, { ...stage, index: 2 }), /cannot/)
  assert.equal((await modelRuns(root, stage)).run!.staged, 0)
  assert.equal(git(root, 'rev-parse', 'HEAD'), run.base)
  assert.equal(git(root, 'show', ':file'), 'first')
  assert.equal(git(root, 'show', ':extra file'), 'hello')
  assert.equal(readFileSync(path.join(seen.get('other')!, 'file'), 'utf8'), 'other\n')
  await assert.rejects(modelRuns(root, stage), /cannot/)
  console.log('Model runs passed: parallel accounts, real Git worktrees, partial failure, stale review, dirty checkout, staged winner')
} finally {
  process.chdir(old)
  rmSync(dir, { recursive: true, force: true })
}
