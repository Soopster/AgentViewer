import type { CliRenderer, KeyEvent } from '@opentui/core'
import { PLUGIN_MANIFESTS } from '../../../lib/plugins/catalog'
import { isPluginEnabled } from '../../../lib/plugins/enablement'
import { getConfiguredTuiTheme } from '../../../lib/tuiState'
import { getThemePalette, type TuiThemePalette } from '../../theme'

type StartupScreen = {
  mount(renderer: CliRenderer, theme: TuiThemePalette): { cover(): void; unmount(): void }
}

const loaders: Readonly<Record<string, () => Promise<StartupScreen>>> = {
  'loading-screen': async () => (await import('../../../plugins/loading-screen/tui/startup')).startupScreen,
}

/** Only a guard against a workspace that never reports ready; Esc skips sooner. */
const STUCK_AFTER_MS = 60_000
/** At most this long for the first frame to reach the terminal before the app's modules block the thread. */
const FIRST_FRAME_MS = 50

export async function openTuiStartupScreen(renderer: CliRenderer) {
  const manifest = PLUGIN_MANIFESTS.find((entry) => 'tuiStartupScreen' in entry && isPluginEnabled(entry.id))
  const load = manifest && loaders[manifest.id]
  if (!load || renderer.isDestroyed || !process.stdout.isTTY) return

  try {
    const [screen, theme] = await Promise.all([load(), getConfiguredTuiTheme()])
    if (renderer.isDestroyed) return
    const mounted = screen.mount(renderer, getThemePalette(theme))
    let deadline: ReturnType<typeof setTimeout> | undefined

    // Registered before the app's listeners, so nothing typed at the splash reaches the hidden workspace.
    function onKey(key: KeyEvent) {
      key.preventDefault()
      key.stopPropagation()
      if (key.name === 'escape') close()
      if (key.ctrl && key.name === 'c') renderer.destroy()
    }

    let closed = false
    function close() {
      if (closed) return
      closed = true
      renderer.keyInput.off('keypress', onKey)
      renderer.off('destroy', close)
      clearTimeout(deadline)
      mounted.unmount()
    }

    renderer.keyInput.on('keypress', onKey)
    renderer.once('destroy', close)
    await new Promise<void>((resolve) => {
      renderer.once('frame', resolve)
      setTimeout(resolve, FIRST_FRAME_MS)
    })

    return {
      close,
      /** Puts the splash back on top once the app has taken over the root. */
      cover() {
        if (!closed) mounted.cover()
      },
      /** Closes as soon as the app is ready behind it, however long that takes. */
      closeWhen(ready: Promise<void>) {
        if (closed) return
        deadline = setTimeout(close, STUCK_AFTER_MS)
        void ready.then(close)
      },
    }
  } catch (error) {
    console.warn('Startup screen failed:', error)
  }
}
