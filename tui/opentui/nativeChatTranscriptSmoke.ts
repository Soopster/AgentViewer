import { TRANSCRIPT_VIEWS } from '../viewSpec'
import { CliRenderEvents, type CliRendererExternalOutputEvent, RGBA } from '@opentui/core'
import { DARK_THEME, LIGHT_THEME } from '../theme'
import assert from 'node:assert/strict'
import { act, testRender } from './testRender'
import { mountChat } from './nativeChat'
import type { ThreadedMessage } from '../../lib/threading'
import { installPluginBlocks } from '../../lib/plugins/blockContributionsHost'
const bunTestSpecifier = 'bun:test'
const { mock } = (await import(bunTestSpecifier)) as { mock: { module(specifier: string, factory: () => unknown): void } }
let copied = ''
mock.module('./app/clipboard', () => ({
  writeClipboard: async (text: string) => {
    copied = text
  },
}))
const injected = '\n\n<brumby_project_memory>\nprivate notes\n</brumby_project_memory>\n\n<brumby_corrections>\nprivate rules\n</brumby_corrections>'
const prompt = 'What is here?'
const answer = [
  '### Workspace',
  '',
  '**Brumby** runs with `bun`.',
  '',
  '| Git status | Count |',
  '|---|---:|',
  '| Staged | 153 |',
  '',
  '```unknown-lexer',
  '  keep <literal> 家',
  '```',
  '',
  '```text',
  'Move cursor → Reset',
  '```',
  '',
  '```typescript',
  'const message = "hello"',
  '  const total = 42 // note',
  '```',
  '',
  '```bash',
  'bun run tui',
  '```',
].join('\n')
const history: ThreadedMessage[] = [
  { role: 'user', uuid: '1', provider: 'codex', requestId: 'old-request', blocks: [{ type: 'text', text: prompt + injected }] },
  { role: 'assistant', uuid: '2', provider: 'codex', blocks: [{ type: 'text', text: answer }] },
  { role: 'user', uuid: '3', provider: 'codex', blocks: [{ type: 'text', text: prompt }] },
  {
    role: 'assistant',
    uuid: 'thought',
    provider: 'codex',
    blocks: [{ type: 'thinking', thinking: 'Checking the workspace', reasoning: { completed: true, startedAt: 0, completedAt: 2700 } }],
  },
  {
    role: 'assistant',
    uuid: '4',
    provider: 'codex',
    blocks: [
      {
        type: 'tool_thread',
        toolUse: { type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'git status ' + '--long '.repeat(45) } },
        result: { type: 'tool_result', tool_use_id: 'a', content: 'ok' },
      },
    ],
  },
]
for (let i = 0; i < 6; i++) {
  const id = 'read' + i
  history.push({
    role: 'assistant',
    uuid: id,
    provider: 'codex',
    blocks: [
      {
        type: 'tool_thread',
        toolUse: { type: 'tool_use', name: 'Read', id, input: { file_path: id + '.ts' } },
        result: { type: 'tool_result', tool_use_id: id, content: 'private' },
      },
    ],
  })
}
for (const width of [42, 120]) {
  if (width === 120) installPluginBlocks()
  const setup = await testRender(null, {
    width,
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
  const theme = width === 42 ? LIGHT_THEME : DARK_THEME
  Object.defineProperty(setup.renderer, 'themeMode', { configurable: true, get: () => (width === 42 ? 'light' : 'dark') })
  function expectColour(text: string, hex: string) {
    const span = setup
      .captureSpans()
      .lines.flatMap((row) => row.spans)
      .find((span) => span.text.includes(text))
    assert.equal(span?.fg.toString(), RGBA.fromHex(hex).toString(), text + ' at ' + width)
  }
  const committed: { text: string; fg: RGBA }[] = []
  setup.renderer.on(CliRenderEvents.EXTERNAL_OUTPUT, ({ snapshot }: CliRendererExternalOutputEvent) => {
    for (const line of snapshot.getSpanLines()) committed.push(...line.spans)
  })
  const painted = (text: string, hex: string) =>
    assert(
      committed.some((span) => span.text.includes(text) && span.fg.toString() === RGBA.fromHex(hex).toString()),
      text + ' at ' + width,
    )
  const output = () =>
    setup.externalOutput
      .take()
      .map((c) => c.text)
      .join('\n')
  let stream: ReadableStreamDefaultController<Uint8Array>
  let requestId: unknown
  const emit = (item: object) =>
    stream.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({ type: 'codex_item_completed', turnId: 'test', item }) + '\n\n'))
  const draw = async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    await setup.renderOnce()
  }
  try {
    await mountChat(
      setup.renderer,
      { provider: 'codex', sessionId: 'resume-id', cwd: '/repo' },
      {
        async readTuiCustomViews() {
          return {
            activeId: null,
            builtins: {},
            views: [
              {
                id: 'sample',
                name: 'Sample',
                base: 'full',
                overrides: {
                  viewTheme: 'light',
                  composerBorder: 'heavy',
                  composerPrompt: '$',
                  composerPlaceholder: 'minimal',
                  composerStatusMarker: '◆',
                  showThinking: false,
                  showToolCalls: false,
                },
              },
            ],
          }
        },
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
          throw new Error('unexpected new session')
        },
        async streamTuiSessionTurn(session, body) {
          assert.equal(session.sessionId, 'resume-id')
          requestId = body.turnRequestId
          return new Response(
            new ReadableStream({
              start(c) {
                stream = c
              },
            }),
          )
        },
        async interruptTuiSessionTurn() {
          throw new Error('unexpected interrupt')
        },
        async runTuiSessionAction() {
          throw new Error('unexpected action')
        },
      },
      history,
    )
    await draw()
    expectColour('Ready', theme.green)
    expectColour('codex', theme.cyan)
    expectColour('Enter', theme.cyan)
    expectColour('send', theme.muted)
    assert.match(setup.captureCharFrame(), /─{20,}\s+› Ask Codex…\s+─{20,}/)
    painted('› What is here?', theme.cyan)
    painted('Codex', theme.muted)
    painted('Ran', theme.amber)
    painted('✓', theme.green)
    painted('"hello"', theme.green)
    painted('// note', theme.dim)
    painted('keep <literal> 家', theme.text)
    painted('Move cursor → Reset', theme.text)
    const colourOf = (token: string) => committed.find((span) => span.text.includes(token))?.fg.toString()
    for (const token of ['const', 'message', 'bun ', 'run tui']) assert(colourOf(token), token)
    assert.notEqual(colourOf('const'), colourOf('message'))
    assert.notEqual(colourOf('bun '), colourOf('run tui'))
    const saved = output()

    assert.match(saved, /○ Thought for 2s · Checking the workspace/)
    assert.match(saved, /3 more actions/)
    assert.match(saved, /Explored \(read5.ts\)/)
    assert.doesNotMatch(saved, /private|brumby_|old-request/)
    assert.equal(saved.split(prompt).length, 3)
    for (const text of ['Workspace', 'Brumby', 'Git status', 'Staged', '153', 'bun run tui', 'git status', '✓']) assert(saved.includes(text), saved)
    assert.doesNotMatch(saved, /###|\*\*|```|---:|\| Staged|tool Bash/)
    const shell = saved.split('\n').find((line) => line.startsWith('● Ran (git status'))
    assert(shell && shell.length <= width && shell.includes('…') && shell.includes('✓'), saved)
    await act(async () => {
      setup.mockInput.pressKey('o', { ctrl: true })
    })
    await draw()
    assert.match(setup.captureCharFrame(), /git status/)
    await act(async () => {
      setup.mockInput.pressEscape()
    })
    await draw()
    assert.doesNotMatch(setup.captureCharFrame(), /git status/)
    await act(async () => {
      await setup.mockInput.typeText('/tools')
      setup.mockInput.pressEnter()
    })
    await draw()
    assert(output().split('--long').length > 30)
    async function view(name: string) {
      await act(async () => {
        await setup.mockInput.typeText('/view ' + name)
        setup.mockInput.pressEnter()
      })
      await draw()
      return output()
    }
    assert.match(await view('antigravity'), /> What is here/)
    assert.doesNotMatch(setup.captureCharFrame(), /Ask Codex|Ready/)
    assert.match(setup.captureCharFrame(), /─{20,}\s+>\s+─{20,}/)
    const sample = await view('sample')
    assert.doesNotMatch(sample, /Checking the workspace|git status|read0.ts/)
    assert.match(sample, /┌.*┐/)
    assert.match(setup.captureCharFrame(), /◆ Ready[\s\S]*┏.*┓\s+┃ *\$ Message…/)
    expectColour('Ready', LIGHT_THEME.green)
    if (width === 120) {
      for (const preset of TRANSCRIPT_VIEWS) {
        const rendered = await view(preset)
        assert(rendered.includes('Workspace') && rendered.includes(prompt), preset + ' ' + rendered.slice(0, 400))
        assert.doesNotMatch(rendered, /brumby_project_memory|private notes/)
      }
    }
    const codex = await view('codex')
    assert.doesNotMatch(setup.captureCharFrame(), /─{20,}|┏|Ready/)
    assert.match(setup.captureCharFrame(), /› Ask Codex/)
    assert.match(codex, /› What is here/)
    assert.doesNotMatch(codex, /Checking the workspace/)
    assert.doesNotMatch(await view('continue'), /git status|read0.ts/)
    assert.match(await view('native'), /Ran \(git status/)
    await act(async () => {
      await setup.mockInput.typeText(prompt)
      setup.mockInput.pressEnter()
    })
    await draw()
    expectColour('Working', theme.amber)
    emit({ type: 'userMessage', id: 'echo', clientId: requestId, content: [{ type: 'text', text: prompt + injected }] })
    await draw()
    assert.doesNotMatch(setup.captureCharFrame(), /private|brumby_|What is here/)
    emit({ type: 'agentMessage', id: 'intro', text: 'Use **Brumby** with `bun`' })
    await draw()
    expectColour('Use', theme.text)
    expectColour('Brumby', theme.text)
    expectColour('bun', theme.cyan)
    emit({ type: 'agentMessage', id: 'one', text: answer })
    await draw()
    expectColour('const', theme.pink)
    expectColour('"hello"', theme.green)
    expectColour('42', theme.amber)
    expectColour('// note', theme.dim)
    assert.match(setup.captureCharFrame(), /bun run tui/)
    assert.doesNotMatch(setup.captureCharFrame(), /###|\*\*|```|---:/)
    committed.length = 0
    stream!.close()
    await draw()
    for (let i = 0; i < 25 && !setup.captureCharFrame().includes('Ready'); i++) await draw()
    painted('"hello"', theme.green)
    painted('// note', theme.dim)
    const live = output()

    assert.equal(live.split(prompt).length, 2, live)
    assert.doesNotMatch(live, /private|brumby_|req:|###|\*\*|```/)
    assert.match(live, /bun run tui/)
    await act(async () => {
      await setup.mockInput.typeText('/copy')
      setup.mockInput.pressEnter()
    })
    await draw()
    assert.equal(copied, answer)
    assert.match(output(), /Copied latest reply/)
    await act(async () => {
      setup.mockInput.pressArrow('up')
    })
    await draw()
    assert(setup.captureCharFrame().includes(prompt))
    await act(async () => {
      setup.mockInput.pressArrow('down')
    })
    await draw()
    assert(!setup.captureCharFrame().includes(prompt))
    await act(async () => {
      await setup.mockInput.typeText(prompt)
      setup.mockInput.pressEnter()
    })
    await draw()
    emit({ type: 'userMessage', id: 'echo2', content: [{ type: 'text', text: prompt + injected }] })
    emit({ type: 'userMessage', id: 'another', clientId: 'different', content: [{ type: 'text', text: prompt }] })
    emit({ type: 'commandExecution', id: 'failed', command: 'false', aggregatedOutput: 'oops', status: 'failed', exitCode: 1 })
    stream!.close()
    await draw()
    painted('✗', theme.red)
    const repeated = output()
    assert.equal(repeated.split(prompt).length, 3, repeated)
    assert.doesNotMatch(repeated, /private|brumby_/)
    assert.match(repeated, /✗|ERROR|exit 1/)
    await act(async () => {
      await setup.mockInput.typeText(prompt)
      setup.mockInput.pressEnter()
    })
    await draw()
    emit({ type: 'userMessage', id: 'echo3', clientId: requestId, content: [{ type: 'text', text: prompt + injected }] })
    stream!.close()
    await draw()
    assert.match(output(), /without a visible reply/)
  } finally {
    await act(async () => {
      setup.renderer.destroy()
    })
  }
}
