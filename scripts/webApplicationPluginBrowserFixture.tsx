import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { runReattachRunningEffect } from '../components/message-view/effects/session'
import type { PendingPermission } from '../lib/permissions'
import { ApplicationPluginHost } from '../components/shell/ApplicationPluginHost'
import { dispatchPluginCommand } from '../lib/plugins/commandBus'
import { useDisabledPlugins } from '../lib/plugins/useDisabledPlugins'
import { applyPluginSettings, DEFAULT_PLUGIN_SETTINGS, withPluginEnabled } from '../lib/plugins/enablement'

const sessions = ['personal', 'work'].map((instance) => ({
  sessionId: 'same',
  provider: 'claude' as const,
  providerInstanceId: instance,
  customTitle: instance === 'work' ? 'Work' : 'Personal',
}))
function Fixture() {
  const [probe, setProbe] = useState(sessions[0])
  const [running, setReattachedRunning] = useState(false)
  const [key, setRunningProbeReadyKey] = useState<string | null>(null)
  const [permissions, setPendingPermissions] = useState<PendingPermission[]>([])
  const sendInFlightRef = useRef(false)
  const awaitingPersistedTurnRef = useRef(false)
  const reattachedRunningRef = useRef(false)
  const pendingMessageBaselineRef = useRef(null)
  reattachedRunningRef.current = running
  useEffect(
    () =>
      runReattachRunningEffect({
        session: probe,
        projectView: undefined,
        setReattachedRunning,
        setRunningProbeReadyKey,
        sendInFlightRef,
        awaitingPersistedTurnRef,
        reattachedRunningRef,
        setPendingPermissions,
        pendingMessageBaselineRef,
      }),
    [probe],
  )
  const disabled = useDisabledPlugins().has('session-alerts')
  return (
    <>
      <ApplicationPluginHost sessions={sessions} selectedSession={sessions[0]} />
      <span data-testid="reattach">
        {key}/{running ? 'running' : 'idle'}/{permissions.map((permission) => permission.id).join(',')}
      </span>
      <button onClick={() => setProbe(sessions[1])}>Read work session</button>
      <button onClick={() => dispatchPluginCommand('session-alerts')}>Open alerts</button>
      <button onClick={() => applyPluginSettings(withPluginEnabled(DEFAULT_PLUGIN_SETTINGS, 'session-alerts', disabled))}>
        {disabled ? 'Enable observer' : 'Disable observer'}
      </button>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<Fixture />)
