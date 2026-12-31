import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { testRender, act } from './testRender'

const cwd = mkdtempSync(join(tmpdir(), 'chat-complete-'))
process.chdir(cwd)
// The fixture must never use the caller's index, even when run from a Git hook.
for (const key of ['GIT_INDEX_FILE', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR']) delete process.env[key]
execFileSync('git', ['init', '-q'])
writeFileSync('example file.ts', 'hello\n')
execFileSync('git', ['add', 'example file.ts'])
writeFileSync('example file.ts', 'changed\n')
const { mountChat } = await import('./nativeChat')
const setup = await testRender(null, {
  width: 80,
  height: 24,
  footerHeight: 5,
  screenMode: 'split-footer',
  externalOutputMode: 'capture-stdout',
  consoleMode: 'disabled',
  exitOnCtrlC: false,
})
const keys = setup.mockInput
const frame = () => setup.captureCharFrame()
const output = () =>
  setup.externalOutput
    .take()
    .map((c) => c.text)
    .join('\n')
const step = async (fn: () => unknown = () => {}) => {
  await act(async () => {
    await fn()
    await new Promise((resolve) => setTimeout(resolve, 35))
  })
  await setup.renderOnce()
}
const type = (text: string) => step(() => keys.typeText(text))
const enter = () => step(() => keys.pressEnter())
const waitFor = async (text: string) => {
  for (let i = 0; i < 60 && !frame().includes(text); i++) await step()
  assert(frame().includes(text), frame())
}
async function expectOutput(pattern: RegExp) {
  let result = output()
  for (let i = 0; i < 60 && !pattern.test(result); i++) {
    await step()
    result += output()
  }
  assert.match(result, pattern)
  return result
}
let sessions = 0
const sent: unknown[] = []
const models: unknown[] = []
try {
  mountChat(
    setup.renderer,
    { provider: 'codex', cwd },
    {
      async readTuiSessionMetadata() {
        return {
          currentModel: 'model-x',
          contextUsage: null,
          models: ['model-x', 'model-y'].map((value) => ({ value, displayName: value.toUpperCase(), description: '' })),
        }
      },
      async readTuiSessions() {
        return [{ provider: 'codex', sessionId: 'past', customTitle: 'Earlier work', cwd }]
      },
      async readTuiSessionDetail(session) {
        if (session.sessionId !== 'past') throw Error('Read failed')
        return {
          info: null,
          rawMessages: [],
          contextUsage: null,
          threadedMessages: [{ uuid: 'prev', role: 'assistant', provider: 'codex', blocks: [{ type: 'text', text: 'Saved reply' }] }],
        }
      },
      async readTuiSessionDiagnostics() {
        return { currentModel: 'model-x', sections: [{ id: 'test', title: 'Context', items: ['recent activity'] }] }
      },
      async readTuiSessionBookmarkIds() {
        return ['prev']
      },
      async createTuiSession() {
        return { provider: 'codex', cwd, isPending: false, sessionId: String(++sessions) }
      },
      async streamTuiSessionTurn(_, body) {
        models.push(body.model)
        sent.push([body.message, Array.isArray(body.attachments) ? body.attachments.map((a) => a.path) : undefined])
        return new Response('event: command-result\ndata: {"message":"done"}\n\n')
      },
      async interruptTuiSessionTurn() {
        throw Error('interrupt')
      },
      async runTuiSessionAction() {
        throw Error('action')
      },
    },
  )
  await type('/')
  assert.match(frame(), /\/help/)
  assert.match(frame(), /\/new/)
  await step(() => keys.pressArrow('down'))
  await step(() => keys.pressEscape())
  assert.doesNotMatch(frame(), /\/new/)
  await type('he')
  await enter()
  assert.match(frame(), /\/help/)
  await enter()
  assert.match(output(), /Shift\+Enter/)
  await type('/git')
  await enter()
  await expectOutput(/example file\.ts/)
  await type('/diff')
  await enter()
  await expectOutput(/changed/)
  mkdirSync('docs')
  for (let i = 0; i < 153; i++) writeFileSync('docs/page-' + i + '.md', 'hello')
  execFileSync('git', ['add', 'docs'])
  writeFileSync('notes.txt', 'local')
  await type('/git')
  await enter()
  const compact = await expectOutput(/Staged 154/)
  assert.match(compact, /Unstaged 1/)
  assert.match(compact, /Untracked 1/)
  assert.match(compact, /docs\//)
  assert.match(compact, /\/git all/)
  assert(compact.split('\n').length <= 14, compact.slice(0, 400))
  await type('/git all')
  await enter()
  await expectOutput(/docs\/page-99.md/)
  assert.equal(sessions, 0)
  await type('check @exa')
  await waitFor('example file.ts')
  await step(() => keys.pressTab())
  assert.match(frame(), /check @example file.ts/)
  await enter()
  assert.deepEqual(sent, [['check @example file.ts', ['example file.ts']]])
  await type('/history')
  await enter()
  assert.match(output(), /check @example file.ts/)
  await type('/new')
  await enter()
  assert.match(frame(), /New chat/)
  await type('/stat')
  await step(() => keys.pressTab())
  assert.match(frame(), /\/status/)
  await enter()
  assert.equal(sessions, 2)
  assert.deepEqual(sent[1], ['/status', undefined])
  output()
  for (const [command, expected] of [
    ['/recent', 'Earlier work'],
    ['/resume 1', 'Saved reply'],
    ['/resume missing', 'Read failed'],
    ['/session', 'past'],
    ['/diagnostics', 'recent activity'],
    ['/find saved', 'Saved reply'],
    ['/bookmarks', 'Saved reply'],
  ] as const) {
    await type(command)
    await enter()
    const result = output()
    assert(result.includes(expected), command + ' ' + result)
  }
  assert.equal(sent.length, 2)
  await type('/model')
  await enter()
  assert.match(frame(), /model-y/)
  await step(() => keys.pressArrow('down'))
  await enter()
  assert.match(frame(), /model-y/)
  for (const text of ['first', 'again', '/model missing', 'still', '/model MODEL-X', 'changed', '/model default', 'reset', '/model model-y', '/new', 'fresh']) {
    await type(text)
    await enter()
  }
  assert.deepEqual(models.slice(2), ['model-y', 'model-y', 'model-y', 'model-x', undefined, undefined])
  assert.match(output(), /No model matches/)
} finally {
  await act(async () => setup.renderer.destroy())
}
