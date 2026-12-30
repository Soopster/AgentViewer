'use client'

import { useEffect, useState, type ComponentType } from 'react'

// These dialogs are mounted only on explicit user input. Load the chunk on
// demand and render on resolution without a Suspense fallback/reveal delay.
export function onDemandDialog<Props extends object>(load: () => Promise<{ default: ComponentType<Props> }>) {
  let loaded: ComponentType<Props> | undefined
  return function OnDemandDialog(props: Props) {
    const [View, setView] = useState(() => loaded)
    useEffect(() => {
      if (View) return
      let live = true
      void load().then(
        (module) => {
          loaded = module.default
          if (live) setView(() => module.default)
        },
        (error) => {
          if (live)
            setView(() => {
              throw error
            })
        },
      )
      return () => {
        live = false
      }
    }, [View])
    return View ? <View {...props} /> : null
  }
}
