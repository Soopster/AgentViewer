import { useEffect, useRef, useState } from 'react'
import type { PluginHandoffService, SwitchPreview } from '../../lib/plugins/handoff'
import type { PluginSessionNavigation } from '../../lib/plugins/bookmarks'
import type { Session } from '../../lib/types'

export function useSwitch(session: Session | null | undefined, service: PluginHandoffService, navigation: PluginSessionNavigation, close: () => void) {
  const [preview, setPreview] = useState<SwitchPreview>()
  const [index, select] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const working = useRef(false)
  const source = session && { provider: session.provider ?? 'claude', providerInstanceId: session.providerInstanceId, sessionId: session.sessionId }
  useEffect(() => {
    if (!source) {
      setError('Select a session first.')
      return
    }
    const abort = new AbortController()
    controller.current = abort
    setPreview(undefined)
    setError('')
    select(0)
    service
      .switchProvider({ source }, abort.signal)
      .then((data) => {
        if (!abort.signal.aborted) setPreview(data)
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message)
      })
    return () => abort.abort()
  }, [source?.provider, source?.providerInstanceId, source?.sessionId, service])
  const choice = preview?.providers[index]
  async function proceed() {
    const signal = controller.current?.signal
    if (!source || !preview || !signal || signal.aborted || working.current || (!choice && !preview.latest)) return
    working.current = true
    setBusy(true)
    setError('')
    try {
      const opened = preview.latest ?? (await service.switchProvider({ source, destination: choice!.id, revision: preview.revision }, signal)).opened
      if (signal.aborted || !opened?.provider) return
      close()
      navigation.open({ provider: opened.provider, sessionId: opened.sessionId, providerInstanceId: opened.providerInstanceId, createdSession: opened })
    } catch (e) {
      if (!signal.aborted) setError(e instanceof Error ? e.message : 'Switch failed')
    } finally {
      working.current = false
      setBusy(false)
    }
  }
  const action = busy ? 'Opening…' : preview?.latest ? 'Open latest session' : choice ? 'Continue with ' + choice.label : 'Continue'
  const description = preview?.latest
    ? 'This conversation continued in another session.'
    : 'The next message includes recent conversation text and tool status. Attachments, raw tool output and reasoning stay in the original session.'
  return { preview, choice, index, select, busy, proceed, error, action, description }
}
