/** @jsxImportSource @opentui/react */
import React from 'react'
import { createCliRenderer, NativeSession } from '@opentui/core'
import { createRoot } from '@opentui/react'
import { openTuiStartupScreen } from './shell/startupPlugins'
import { installFrameRequests } from './frameRequests'
import { startupReady } from './shell/startupReady'
import { TUI_RENDER_POLICY } from './renderPolicy'
import { preloadLegacyDrafts } from '../../lib/tuiComposerState'
import { flushLastSeen } from '../../lib/tuiLastSeen'
import { createCompactingStdout } from './compactStdout'
import { startRawHeapSampler, reportWorkerHeap } from './workerHeapProbe'
import { installProcessWarningRouting } from '../../lib/processWarnings'
import { installUserKeys, readUserKeyConfig, resolveChords } from './userKeys'
import { COMMANDS } from './app/commands'
import { installTuiUiInteractionSink } from './uiInteractionSink'
import { isRemoteAttached } from '../../lib/tui/remote'
import { bootSchedules } from '../../lib/schedules/boot'
import { installBulkReadHelper } from './bulkReadClient'
import { stopRecordingRawFrames } from '../../lib/rawFrames'
import { installIdleMemory } from './idleMemory'
import { collectAfterLoading } from './isolateMemory'

// A runtime warning prints straight onto the alternate screen; send it to
// OpenTUI's captured console instead.
installProcessWarningRouting((text) => console.warn(text))

installFrameRequests()

// Mouse capture is what makes clicks, the wheel and in-app selection work, and
// it is also what takes the terminal's own selection away — which is the one
// people rely on inside tmux and over SSH. Opting out keeps everything else.
const mouseDisabled = process.env.BRUMBY_DISABLE_MOUSE === '1'

// The user's own ⌃K chords (keys.json), installed before the first render.
installTuiUiInteractionSink()
installUserKeys(resolveChords(readUserKeyConfig(), new Map(COMMANDS.map((command) => [command.id, command.label]))))

// Attached, the daemon fires schedules; otherwise this process does (under the lease).
// Two seconds in: well after the first frame, and off the boot path.
if (!isRemoteAttached()) bootSchedules({ delayMs: 2000 })

// Frames wait here to be written. The library keeps 128 blocks of 64KB and uses each in turn, so all
// 8MB are in memory within a few hundred frames; one frame of this app is a few KB.
const compacting = TUI_RENDER_POLICY.compactOutput ? createCompactingStdout() : undefined
const nativeSession = new NativeSession(compacting ?? process.stdout, {
  output: { chunkSize: 16_384, spanCapacity: 64, maxBytes: BigInt(1_048_576), controlCapacity: 4_096 },
  // Room for this many native objects is set aside at once. 60 sessions browsed left ~1,600; the library allows for 65,536.
  context: { objectCapacity: 32_768, renderCellsMax: 1_000_000 },
})

const renderer = await createCliRenderer({
  nativeSession,
  exitOnCtrlC: false,
  screenMode: 'alternate-screen',
  useMouse: !mouseDisabled,
  // Bound terminal output on Windows while preserving fast-host navigation.
  maxFps: TUI_RENDER_POLICY.maxFps,
  ...(compacting ? { stdout: compacting } : {}),
  useKittyKeyboard: {
    disambiguate: true,
    alternateKeys: true,
    allKeysAsEscapes: true,
  },
})

installIdleMemory(renderer)

const exitAfterClose = () => {
  // The destroy event fires before native terminal teardown has finished.
  // Keep the process alive until mouse reporting and raw input are restored.
  void renderer.closed.then(
    async () => {
      await flushLastSeen()
      process.exit(0)
    },
    (error) => {
      console.error('Failed to restore the terminal:', error)
      process.exit(1)
    },
  )
}
renderer.once('destroy', exitAfterClose)

// The native renderer sends only the cells that changed since the last frame.
// Some hosts (Windows Terminal and other ConPTY terminals) coalesce those
// positioned writes wrongly and leave fragments behind until a resize. This
// asks for a whole-screen repaint every frame instead — more bytes, no residue.
// The flag is the renderer's own resize/resume repaint request; OpenTUI
// has no public switch for it, so it is feature-detected and reported if gone.
if (process.env.BRUMBY_FULL_REPAINT === '1') {
  const repaintable = renderer as unknown as { forceFullRepaintRequested?: boolean }
  if (typeof repaintable.forceFullRepaintRequested === 'boolean') {
    renderer.setFrameCallback(async () => {
      repaintable.forceFullRepaintRequested = true
    })
  } else {
    console.warn('BRUMBY_FULL_REPAINT is not supported by this OpenTUI version')
  }
}

// The renderer follows resizes itself only when its stdout is process.stdout, which a
// compacting wrapper is not (Windows emits 'resize' on the stream, POSIX SIGWINCH).
if (TUI_RENDER_POLICY.compactOutput) {
  // Use the same debounced path as native stdout. It also remembers a
  // shrink and return to the original size that still needs a repaint.
  const followResize = () => {
    if (process.stdout.columns > 0 && process.stdout.rows > 0) renderer.requestResize(process.stdout.columns, process.stdout.rows)
  }
  process.stdout.on('resize', followResize)
  if (process.platform !== 'win32') process.on('SIGWINCH', followResize)
  renderer.once('destroy', () => {
    process.stdout.off('resize', followResize)
    if (process.platform !== 'win32') process.off('SIGWINCH', followResize)
  })
}

// The terminals this TUI holds can be driven from a shell: `brumby terminal …`.
// A socket that cannot be made is not worth a failed launch.
if (process.env.BRUMBY_TERMINAL_CONTROL !== '0') {
  void import('./terminalControl').then(({ startTerminalControl }) => startTerminalControl()).catch(() => {})
}

// The app loads, mounts and reads its first session behind the startup screen.
let startup = await openTuiStartupScreen(renderer)
function CoverWithStartup() {
  React.useLayoutEffect(() => startup?.cover(), [])
  return null
}
try {
  if (!renderer.isDestroyed) {
    const [{ default: OpenTuiApp }, { installWorkerSessionReads }] = await Promise.all([import('./App'), import('./workerSessionReads'), preloadLegacyDrafts()])
    installWorkerSessionReads()
    installBulkReadHelper()
    stopRecordingRawFrames()
    collectAfterLoading()
    if (!renderer.isDestroyed) {
      createRoot(renderer).render(
        <>
          <OpenTuiApp startupCommand={process.env.BRUMBY_START_COMMAND} />
          <CoverWithStartup />
        </>,
      )
      startup?.closeWhen(startupReady)
      // Its animation is ~1.5MB of cells.
      void startupReady.then(() => {
        startup = undefined
      })
    }
  }
} catch (error) {
  startup?.close()
  renderer.off('destroy', exitAfterClose)
  renderer.destroy()
  await renderer.closed.catch(() => {})
  throw error
}

// Boot footprint of the main isolate (BRUMBY_TUI_MEM=1 only).
setTimeout(() => reportWorkerHeap('main', true), 4000)
startRawHeapSampler('main')
