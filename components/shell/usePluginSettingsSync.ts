'use client'

// The saved plugin choice, loaded into the shared enablement store on page load.
import { useEffect } from 'react'
import { applyPluginSettings, decodePluginSettings } from '@/lib/plugins/enablement'
import { sharedJson } from '@/lib/web/poll'
import { applyWebLocalPlugins } from './localPlugins'

/** Loads the saved choice once; the manager and every host read the shared store. */
export function usePluginSettingsSync(): void {
  useEffect(() => {
    let live = true
    void sharedJson('/api/plugins', 1000).then(
      (result) => { if (live && result.ok) { applyWebLocalPlugins(result.body); applyPluginSettings(decodePluginSettings(result.body)) } },
      () => {},
    )
    return () => { live = false }
  }, [])
}
