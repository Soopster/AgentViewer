import { startPoll } from '../web/poll'
import { useEffect, useRef } from 'react'
import { modAppCommands, modAppStore, type ModAppSnapshot } from './modApp'
import { listLocalPluginManifests, localPluginsVersion, subscribeLocalPlugins } from './catalog'
import { isPluginEnabled, subscribePluginEnablement } from './enablement'
import { readLocalModDiagnostics, readModDiagnostics, subscribeModDiagnostics } from './modDiagnostics'

type Publication = {
  revision: number
  app: ModAppSnapshot
  mods: { id: string; title: string; enabled: boolean }[]
  diagnostics: ReturnType<typeof readModDiagnostics>
}
/** Readers outside the app take a snapshot up to 15s old, and each one is encoded and written on the thread that draws. */
const PUBLISH_EVERY_MS = 2_000
let publisher: ((value: Publication) => void | Promise<void>) | null = null
export function setModInspectionPublisher(next: NonNullable<typeof publisher>): void {
  publisher = next
}
export function useModAppHost(
  value: Omit<ModAppSnapshot, 'version' | 'instanceId' | 'commands'>,
  actions: Parameters<typeof modAppStore.bind>[0] & { readFocus?: () => boolean | null },
): void {
  const instance = useRef<string>('')
  const revision = useRef(0)
  const latest = useRef({ value, readFocus: actions.readFocus })
  latest.current = { value, readFocus: actions.readFocus }
  useEffect(() => modAppStore.bind(actions), [actions])
  // Views see a change at once; the inspection file is written once per burst of them, and no more often than it is worth.
  const soon = useRef<() => void>(() => {})
  useEffect(() => {
    instance.current ||= `${value.renderer}-${globalThis.crypto.randomUUID()}`
    let stopped = false
    let pending = false
    let dirty = false
    let sent: { app: ModAppSnapshot; signature: string } | undefined
    let sentAt = -Infinity
    const publish = async (heartbeat = false) => {
      if (stopped) return
      if (pending) {
        dirty = true
        return
      }
      pending = true
      const { value: current, readFocus } = latest.current
      modAppStore.publish({
        ...current,
        focused: readFocus ? readFocus() : current.focused,
        version: 1,
        instanceId: instance.current,
        commands: modAppCommands(current.renderer, current.cwd, current.selectedKey),
      })
      try {
        const body = {
          app: modAppStore.getSnapshot(),
          mods: listLocalPluginManifests().map((mod) => ({ id: mod.id, title: mod.title, enabled: isPluginEnabled(mod.id) })),
          diagnostics: readLocalModDiagnostics(),
        }
        // A render that changed nothing sends nothing; the heartbeat keeps the file fresh.
        // The store preserves snapshot identity until its public data changes.
        const signature = JSON.stringify([localPluginsVersion(), body.mods, body.diagnostics])
        if (heartbeat || body.app !== sent?.app || signature !== sent.signature) {
          await publisher?.({ revision: ++revision.current, ...body })
          sent = { app: body.app, signature }
          sentAt = performance.now()
        }
      } catch {
        /* inspection failures never interrupt the app */
      } finally {
        pending = false
        if (dirty) {
          dirty = false
          queueMicrotask(() => {
            void publish()
          })
        }
      }
    }
    let debounce: ReturnType<typeof setTimeout> | undefined
    soon.current = () => {
      if (debounce !== undefined || stopped) return
      debounce = setTimeout(
        () => {
          debounce = undefined
          void publish()
        },
        Math.max(250, sentAt + PUBLISH_EVERY_MS - performance.now()),
      )
    }
    // A selection just before a tick must not suppress that tick. Waiting for
    // the next one could leave the file stale for up to nine seconds.
    const stopHeartbeat = startPoll(() => publish(true), 10_000, { hiddenMs: 12_000, immediate: false })
    const offMods = subscribeLocalPlugins(() => soon.current())
    const offEnabled = subscribePluginEnablement(() => soon.current())
    const offErrors = subscribeModDiagnostics(() => soon.current())
    return () => {
      stopped = true
      soon.current = () => {}
      clearTimeout(debounce)
      stopHeartbeat()
      offMods()
      offEnabled()
      offErrors()
    }
  }, [value.renderer])
  useEffect(() => {
    if (!instance.current) return
    modAppStore.publish({
      ...value,
      focused: actions.readFocus ? actions.readFocus() : value.focused,
      version: 1,
      instanceId: instance.current,
      commands: modAppCommands(value.renderer, value.cwd, value.selectedKey),
    })
    soon.current()
  }, [value, actions])
}
