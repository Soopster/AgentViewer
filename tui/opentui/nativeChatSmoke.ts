import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { testRender, act } from './testRender'
import { mountChat, chatOptions } from './nativeChat'

const help = execFileSync(process.execPath, ['bin/brumby.mjs', 'chat', '--source', '--help'], { encoding: 'utf8' })
assert.match(help, /--source/)
assert.deepEqual(chatOptions(['--provider', 'codex', '--session', 'abc']), { provider: 'codex', sessionId: 'abc' })
assert.throws(() => chatOptions(['--provider', 'invalid']))
assert.throws(() => chatOptions(['--session']))
const setup = await testRender(null, {
  useMouse: false,
  width: 80,
  height: 24,
  screenMode: 'split-footer',
  externalOutputMode: 'capture-stdout',
  footerHeight: 5,
  consoleMode: 'disabled',
  exitOnCtrlC: false,
})
// The test renderer has no physical terminal to erase. Drop prior screen commits.
setup.renderer.resetSplitFooterForReplay = () => {
  setup.externalOutput.take()
}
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
  await mountChat(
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
      async readTuiProviderInstances() {
        return { selected: null, choices: [] }
      },
      async createTuiSession({ provider, cwd }) {
        if (provider === 'codex') {
          assert.equal(cwd, '/repo')
          return { sessionId: 'codex-id', provider, cwd, isPending: false }
        }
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
  const ctrl = async (key: string) => {
    setup.mockInput.pressKey(key, { ctrl: true })
    await wait()
  }
  await setup.mockInput.typeText('draft text')
  await ctrl('t')
  assert.doesNotMatch(setup.captureCharFrame(), /draft text/)
  const clickTab = async (label: string) => {
    const line = setup
      .captureCharFrame()
      .split('\n')
      .find((row) => row.includes(label))
    assert(line)
    await setup.mockMouse.click(line.indexOf(label) + 2, (setup.renderer as unknown as { renderOffset: number }).renderOffset)
    await wait()
  }
  assert.match(setup.captureCharFrame(), /1 New +│ +› 2 New/)
  await clickTab('1 New')
  assert.match(setup.captureCharFrame(), /draft text/)
  setup.resize(42, 20)
  await wait()
  await clickTab('2 New')
  assert.doesNotMatch(setup.captureCharFrame(), /draft text/)
  setup.resize(80, 24)
  await ctrl('p')
  assert.match(setup.captureCharFrame(), /draft text/)
  await ctrl('w')
  assert.equal(setup.renderer.useMouse, false)
  await submit('first')
  assert.equal(created, 1)
  emit({ sessionId: 'real' }, 'session')
  emit({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Live reply' } } })
  await wait()
  assert.match(setup.captureCharFrame(), /Live reply/)
  await ctrl('t')
  assert.doesNotMatch(setup.captureCharFrame(), /Live reply/)
  await ctrl('w')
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
  await submit('/provider')
  assert.match(setup.captureCharFrame(), /› Claude/)
  setup.mockInput.pressEscape()
  await wait()
  await submit('switch soon')
  await submit('/provider codex')
  assert.match(setup.captureCharFrame(), /Working.*claude/)
  assert.match(output(), /after this turn/)
  stream!.close()
  await wait()
  assert.match(setup.captureCharFrame(), /Ask Codex/)
  await submit('codex question')
  assert.equal(requests.at(-1), 'codex-id:codex question')
  stream!.close()
  await wait()
  await submit('/provider')
  setup.mockInput.pressArrow('up')
  setup.mockInput.pressEnter()
  await wait()
  assert.match(setup.captureCharFrame(), /Ask Claude/)
  await submit('back')
  assert.equal(requests.at(-1), 'real:back')
  stream!.close()
  await wait()
  await submit('background')
  await ctrl('t')
  await setup.mockInput.typeText('keep this draft')
  emit({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Background finished' } } })
  stream!.close()
  await wait()
  assert.match(setup.captureCharFrame(), /keep this draft/)
  assert.match(setup.captureCharFrame(), /◆/)
  assert.doesNotMatch(output(), /Background finished/)
  await ctrl('n')
  assert.match(output(), /Background finished/)
  await ctrl('p')
  assert.match(setup.captureCharFrame(), /keep this draft/)
  assert.doesNotMatch(output(), /Background finished/)
  await ctrl('w')
  const codexOutput = output()
  assert.match(codexOutput, /codex question/)
  assert.doesNotMatch(codexOutput, /Background finished/)
  await clickTab('1 claude')
  const restored = output()
  assert.match(restored, /Background finished/)
  assert.doesNotMatch(restored, /codex question|┌─/)
  assert.equal(created, 1)
  assert(!requests.some((request) => request.includes('/provider')))
} finally {
  await act(async () => {
    setup.renderer.destroy()
  })
}
