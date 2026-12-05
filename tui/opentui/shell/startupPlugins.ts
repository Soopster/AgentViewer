import type { CliRenderer, KeyEvent } from '@opentui/core'
import { PLUGIN_MANIFESTS } from '../../../lib/plugins/catalog'
import { isPluginEnabled } from '../../../lib/plugins/enablement'
import { getConfiguredTuiTheme } from '../../../lib/tuiState'
import { getThemePalette, type TuiThemePalette } from '../../theme'

type StartupScreen = {
  introMs: number
  mount(renderer: CliRenderer, theme: TuiThemePalette): () => void
}

const loaders: Readonly<Record<string, () => Promise<StartupScreen>>> = {
  'loading-screen': async () => (await import('../../../plugins/loading-screen/tui/startup')).startupScreen,
}

export async function openTuiStartupScreen(renderer: CliRenderer) {
  const manifest = PLUGIN_MANIFESTS.find((entry) => 'tuiStartupScreen' in entry && isPluginEnabled(entry.id))
  const load = manifest && loaders[manifest.id]
  if (!load || renderer.isDestroyed || !process.stdout.isTTY) return

  try {
    const [screen, theme] = await Promise.all([load(), getConfiguredTuiTheme()])
    if (renderer.isDestroyed) return
    const unmount = screen.mount(renderer, getThemePalette(theme))
    const intro = Promise.withResolvers<void>()
    const timer = setTimeout(intro.resolve, screen.introMs)

    function onKey(key: KeyEvent) {
      if (key.name === 'escape') close()
      if (key.ctrl && key.name === 'c') renderer.destroy()
    }

    let closed = false
    function close() {
      if (closed) return
      closed = true
      renderer.keyInput.off('keypress', onKey)
      renderer.off('destroy', close)
      clearTimeout(timer)
      intro.resolve()
      unmount()
    }

    renderer.keyInput.on('keypress', onKey)
    renderer.once('destroy', close)
    // Module evaluation can block animation ticks on the JS thread. Play the
    // short intro first, then keep the screen mounted until the workspace loads.
    await intro.promise
    return close
  } catch (error) {
    console.warn('Startup screen failed:', error)
  }
}
