/** @jsxImportSource @opentui/react */
// Agent blame setup in the TUI: lists the editors, shows the selected one's
// snippet and notes, moves with j, and copies the snippet with c.
import React from 'react'
import assert from 'node:assert/strict'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'

const copied: string[] = []
const { module } = await import('../../plugins/agent-blame/tui')
const View = module.views['agent-blame']!
let keys: ((key: { name: string; sequence: string; ctrl: boolean; shift: boolean }) => unknown) | null = null
const view = await testRender(
  <View
    pluginId="agent-blame"
    surfaceId="agent-blame"
    instanceId="b"
    placement="overlay"
    target={{ sessionKey: null, cwd: null }}
    theme={DARK_THEME}
    accent={DARK_THEME.cyan}
    syntaxStyle={null}
    width={130}
    height={30}
    focused
    zIndex={60}
    services={{
      clipboard: {
        write: async (text) => {
          copied.push(text)
        },
      },
      notices: { show: () => {} },
    }}
    useState={((name: string, initial: unknown) => React.useState(initial)) as never}
    onDispose={() => () => {}}
    registerKeys={(handler) => {
      keys = handler as never
    }}
    setCapture={() => {}}
    runCommand={() => false}
    close={() => {}}
  />,
  { width: 130, height: 30 },
)
const press = async (sequence: string) => {
  await act(async () => {
    keys?.({ name: sequence, sequence, ctrl: false, shift: false })
  })
  await act(async () => {
    await view.flush()
  })
}
try {
  await act(async () => {
    await view.flush()
  })
  let frame = view.captureCharFrame()
  assert(frame.includes('Neovim (0.11+)') && frame.includes("vim.lsp.config('agent_blame'") && frame.includes('Helix'), frame)
  await press('j')
  frame = view.captureCharFrame()
  assert(frame.includes('[language-server.agent-blame]'), 'j did not show the next editor')
  await press('c')
  assert(copied[0]?.startsWith('[language-server.agent-blame]'), 'c did not copy the snippet')
  console.log('Agent blame TUI: editors listed, j moves, c copies the setup.')
} finally {
  act(() => view.renderer.destroy())
}
process.exit(0)
