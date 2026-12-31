import assert from 'node:assert/strict'
import { testRender, act } from './testRender'
import { mountChat, chatOptions } from './nativeChat'

assert.deepEqual(chatOptions(['--provider', 'codex', '--session', 'abc']), { provider: 'codex', sessionId: 'abc' })
assert.throws(() => chatOptions(['--provider', 'invalid']))
assert.throws(() => chatOptions(['--session']))
const setup = await testRender(null, {
  width: 80,
  height: 24,
  screenMode: 'split-footer',
  externalOutputMode: 'capture-stdout',
  footerHeight: 5,
  consoleMode: 'disabled',
  exitOnCtrlC: false,
})
const requests: string[] = []
let created = 0,
  interrupts = 0
let stream: ReadableStreamDefaultController<Uint8Array>
const decisions: unknown[] = []
const output = () =>
  setup.externalOutput
    .take()
    .map((commit) => commit.text)
    .join('\n')
const wait = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 90))
  })
  await setup.renderOnce()
}
const submit = async (text: string) => {
  await act(async () => {
    await setup.mockInput.typeText(text)
    setup.mockInput.pressEnter()
  })
  await wait()
}
const emit = (value: unknown, event = 'message') => stream.enqueue(new TextEncoder().encode('event: ' + event + '\ndata: ' + JSON.stringify(value) + '\n\n'))
try {
  mountChat(
    setup.renderer,
    { provider: 'claude' },
    {
      async readTuiSessionMetadata() {
        throw Error('unexpected model read')
      },
      async readTuiSessions() {
        throw Error('unexpected session listing')
      },
      async readTuiSessionDetail() {
        throw Error('unexpected session read')
      },
      async readTuiSessionBookmarkIds() {
        throw Error('unexpected bookmark read')
      },
      async readTuiSessionDiagnostics() {
        throw Error('unexpected diagnostics')
      },
      async createTuiSession() {
        created++
        return { sessionId: 'draft', provider: 'claude', isPending: true, cwd: '/repo' }
      },
      async streamTuiSessionTurn(session, body) {
        requests.push(session.sessionId + ':' + body.message)
        return new Response(
          new ReadableStream({
            start(controller) {
              stream = controller
            },
          }),
        )
      },
      async runTuiSessionAction(_, body) {
        decisions.push(body.response)
        return {}
      },
      async interruptTuiSessionTurn() {
        interrupts++
        stream.close()
        return undefined
      },
    },
  )
  await wait()
  assert.equal(created, 0)
  await submit('first')
  assert.equal(created, 1)
  emit({ sessionId: 'real' }, 'session')
  emit({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Live reply' } } })
  await wait()
  assert.match(setup.captureCharFrame(), /Live reply/)
  const delta = (text: string) => emit({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } })
  delta('\nSecond line\nThird line')
  await wait()
  assert.match(setup.captureCharFrame(), /Live reply\s+Second line\s+Third line/)
  delta('\n' + 'wide 界 '.repeat(180))
  delta('newest words')
  await wait()
  assert.match(setup.captureCharFrame(), /newest\s+words/)
  assert.doesNotMatch(setup.captureCharFrame(), /Live reply/)
  setup.resize(44, 16)
  await wait()
  assert.match(setup.captureCharFrame(), /newest\s+words/)
  setup.resize(80, 24)
  await wait()
  assert.match(setup.captureCharFrame(), /newest\s+words/)
  assert.doesNotMatch(output(), /Live reply|newest/)
  emit({ type: 'claude_permission', event: { type: 'permission.requested', data: { requestId: 'p1', toolName: 'Bash', input: { command: 'echo hi' } } } })
  await wait()
  assert.match(output(), /echo hi/)
  await submit('/deny')
  assert.deepEqual(decisions, ['reject'])
  stream!.close()
  await wait()
  assert.equal(output().match(/Live reply/g)?.length, 1)
  assert.equal(setup.renderer.footerHeight, 5)
  await submit('second')
  assert.deepEqual(requests, ['draft:first', 'real:second'])
  await act(async () => {
    setup.mockInput.pressKey('c', { ctrl: true })
  })
  await wait()
  assert.equal(interrupts, 1)
  assert.match(setup.captureCharFrame(), /Ready/)
  await submit('third')
  emit({ error: 'test failure' }, 'error')
  await wait()
  assert.match(output(), /test failure/)
} finally {
  await act(async () => {
    setup.renderer.destroy()
  })
}
