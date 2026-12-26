/** @jsxImportSource @opentui/react */
import React, { useState } from 'react'
import { testRender, act, watchCells } from './testRender'
import { usePaste } from '@opentui/react'
import { NEW_SESSION_LOADING_FRAMES, NewSessionModal } from './NewSessionModal'
import { DARK_THEME as CYBER_THEME } from '../theme'

function assertFrameIncludes(frame: string, text: string): void {
  if (!frame.includes(text)) {
    throw new Error(`Expected OpenTUI frame to include "${text}"`)
  }
}

type PasteCapableRenderer = {
  keyInput?: {
    listenerCount?(event: string): number
    processPaste(bytes: Uint8Array): void
  }
}

function SmokeApp() {
  const [pasted, setPasted] = useState('waiting')

  usePaste((event) => {
    event.preventDefault()
    setPasted(new TextDecoder().decode(event.bytes))
  })

  return (
    <box flexDirection="column" width={48} height={6} paddingX={1}>
      <text selectable>Agent Viewer TUI smoke</text>
      <text selectable>{`Paste: ${pasted}`}</text>
    </box>
  )
}

const setup = await testRender(<SmokeApp />, { width: 48, height: 6 })

try {
  await act(async () => {
    await setup.flush()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  assertFrameIncludes(setup.captureCharFrame(), 'Agent Viewer TUI smoke')

  const keyInput = (setup.renderer as PasteCapableRenderer).keyInput
  if (!keyInput) throw new Error('OpenTUI test renderer did not expose paste input')
  const pasteListenerCount = keyInput.listenerCount?.('paste') ?? null

  await act(async () => {
    keyInput.processPaste(new TextEncoder().encode('from smoke'))
  })
  await setup.flush()
  const pastedFrame = setup.captureCharFrame()
  if (!pastedFrame.includes('Paste: from smoke')) {
    throw new Error(`Expected paste hook frame update; paste listeners: ${pasteListenerCount ?? 'unknown'}\n${pastedFrame}`)
  }

  console.log('OpenTUI smoke render passed')
} finally {
  act(() => {
    setup.renderer.destroy()
  })
}

const modalSetup = await testRender(
  <NewSessionModal
    theme={CYBER_THEME}
    width={72}
    height={20}
    provider="opencode"
    cwd="/tmp/project"
    busy
    onCycleProvider={() => {}}
    onBrowseFolder={() => {}}
    onCreate={() => {}}
    onClose={() => {}}
    onKeyHandlerReady={() => {}}
  />,
  { width: 72, height: 20 },
)

try {
  await act(async () => {
    await modalSetup.flush()
    await new Promise((resolve) => setTimeout(resolve, 110))
  })
  const loadingFrame = modalSetup.captureCharFrame()
  assertFrameIncludes(loadingFrame, 'Creating and loading session')
  if (!NEW_SESSION_LOADING_FRAMES.some((frame) => loadingFrame.includes(frame))) {
    throw new Error(`Expected animated new-session loading indicator:\n${loadingFrame}`)
  }
  const { frames, runs } = await watchCells(modalSetup, 800)
  if (frames !== 0 || new Set(runs.map((run) => run.text)).size < 3) {
    throw new Error(`The new-session indicator should turn without drawing a frame: ${frames} frames, ${JSON.stringify(runs)}`)
  }
} finally {
  act(() => {
    modalSetup.renderer.destroy()
  })
}
