'use client'

// The saved plugin choice, loaded into the shared enablement store on page load.
import { useEffect } from 'react'
import { applyPluginSettings, decodePluginSettings } from '@/lib/plugins/enablement'
import { useWebStartup } from './WebStartupProvider'
import { applyWebLocalPlugins } from './localPlugins'

/** Loads the saved choice once; the manager and every host read the shared store. */
export function usePluginSettingsSync(): void {
  const startup = useWebStartup()
  useEffect(() => {
    let live = true
    void startup.read('/api/plugins', 1000).then(
      (result) => {
        if (live && result.ok) {
          applyWebLocalPlugins(result.body)
          applyPluginSettings(decodePluginSettings(result.body))
        }
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [startup])
}
