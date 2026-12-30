/** @jsxImportSource @opentui/react */
import { PopoverDetachButton, popoverFrameCells, popoverRootProps, KeyHints, rowMouse } from '../../../tui/opentui/shell/sdk'
import { useTuiIcons } from '../../../tui/opentui/shell/sdk'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPluginResourceScope } from '../../../lib/plugins/lifecycle'
import type { TuiPluginViewProps, TuiThemePalette } from '../../../tui/opentui/shell/sdk'
import { getProviderAccent } from '../../../tui/opentui/shell/sdk'
import type { Session } from '../../../lib/types'
import { addressableSessionKey, type AddressableSession } from '../../../lib/crossSessionMessagingTypes'
import { sessionIdentityKey } from '../../../lib/sessionIdentity'
import type { PluginMessagingService } from '../../../lib/plugins/messaging'

type MessagingKeyEvent = { name: string; ctrl: boolean; shift: boolean; sequence: string }

function useLocalState<T>(_name: string, initial: T) {
  return useState(initial)
}

type Props = {
  messaging: PluginMessagingService
  useState?: TuiPluginViewProps['useState']
  currentSession: Session | null
  theme: TuiThemePalette
  width: number
  height: number
  onClose: () => void
  onNotice: (tone: 'info' | 'error', text: string, durationMs?: number) => void
  onKeyHandlerReady: (handler: (key: MessagingKeyEvent) => boolean) => void
  /** Fill the given box inside a window, with no frame of its own. */
  docked?: boolean
  /** Shows the `⧉ window` button: break the popover out into a window. */
  onDetach?: () => void
  /** The message field has the keyboard, so a window must route keys to it first. */
  onCaptureChange?: (capture: boolean) => void
}

export function CrossSessionMessagingPopover({
  currentSession,
  messaging,
  useState: useScopedState = useLocalState,
  theme,
  width,
  height,
  onClose,
  onNotice,
  onKeyHandlerReady,
  docked = false,
  onDetach,
  onCaptureChange,
}: Props) {
  const icons = useTuiIcons()
  const [sessions, setSessions] = useState<AddressableSession[]>([])
  const [recipient, setRecipientState] = useScopedState('recipient', '')
  const [draft, setDraft] = useScopedState('draft', '')
  const [focus, setFocus] = useScopedState<'sessions' | 'composer'>('focus', 'sessions')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const selectedIndex = Math.max(
    0,
    sessions.findIndex((session) => addressableSessionKey(session) === recipient),
  )
  const selected = sessions[selectedIndex] ?? null

  const owner = currentSession ? sessionIdentityKey(currentSession) : null
  const lifetime = useRef<AbortSignal | null>(null)
  const reads = useRef(0)
  const sendPending = useRef(false)
  const draftVersion = useRef(0)
  const latest = useRef(recipient)
  const setRecipient = useCallback(
    (value: string) => {
      latest.current = value
      setRecipientState(value)
    },
    [setRecipientState],
  )
  useLayoutEffect(() => {
    latest.current = recipient
  }, [recipient])
  useLayoutEffect(() => {
    const scope = createPluginResourceScope('messaging')
    lifetime.current = scope.signal
    sendPending.current = false
    setSending(false)
    return () => scope.dispose()
  }, [owner])

  const reload = useCallback(async () => {
    const signal = lifetime.current
    if (!signal || signal.aborted) return
    const request = ++reads.current
    setLoading(true)
    try {
      const next = await messaging.list(owner ?? undefined, signal)
      if (signal.aborted || request !== reads.current) return
      setSessions(next)
      setRecipient(next.some((session) => addressableSessionKey(session) === latest.current) ? latest.current : next[0] ? addressableSessionKey(next[0]) : '')
    } catch (error) {
      if (!signal.aborted && request === reads.current) onNotice('error', error instanceof Error ? error.message : 'Failed to list sessions')
    } finally {
      if (!signal.aborted && request === reads.current) {
        // eslint-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- inside finally; only the current read can finish loading
        setLoading(false)
      }
    }
  }, [owner, onNotice, setRecipient, messaging])

  useEffect(() => {
    void reload()
  }, [reload])

  const submit = useCallback(async () => {
    const text = draft.trim()
    const signal = lifetime.current
    if (!selected || !text || !signal || signal.aborted || sendPending.current) return
    const target = addressableSessionKey(selected)
    const submittedVersion = draftVersion.current
    sendPending.current = true
    setSending(true)
    try {
      const fromName =
        currentSession?.customTitle?.trim() ||
        currentSession?.summary?.trim() ||
        (currentSession ? `session-${currentSession.sessionId.slice(0, 6)}` : 'Brumby TUI')
      const result = await messaging.send(
        {
          fromSessionId: currentSession?.sessionId,
          fromAddress: currentSession ? sessionIdentityKey(currentSession) : undefined,
          fromName,
          toName: addressableSessionKey(selected),
          text,
        },
        signal,
      )
      if (!result.delivered) throw new Error(result.error || 'Message was not delivered')
      if (signal.aborted) return
      if (latest.current === target && draftVersion.current === submittedVersion) {
        setDraft('')
        setFocus('sessions')
        onNotice(
          'info',
          result.mode === 'steered' ? `Delivered to ${result.targetName ?? selected.name}` : `Started a turn for ${result.targetName ?? selected.name}`,
        )
      }
      void reload()
    } catch (error) {
      if (!signal.aborted) onNotice('error', error instanceof Error ? error.message : 'Cross-session messaging failed')
    } finally {
      if (!signal.aborted) {
        sendPending.current = false
        // eslint-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- inside finally; an aborted lifetime cannot finish a newer send
        setSending(false)
      }
    }
  }, [currentSession, draft, onNotice, reload, selected, setDraft, setFocus, messaging])

  const handleKey = useCallback(
    (key: MessagingKeyEvent): boolean => {
      if (focus === 'composer') {
        if (key.name === 'escape') {
          setFocus('sessions')
          return true
        }
        if (key.name === 'tab') {
          setFocus('sessions')
          return true
        }
        if (key.name === 'return') {
          void submit()
          return true
        }
        return false
      }
      if (key.name === 'escape' || key.name === 'q' || (key.name === 'm' && key.shift) || key.sequence === 'M') {
        onClose()
        return true
      }
      if (key.name === 'j' || key.name === 'down') {
        const next = sessions[Math.min(selectedIndex + 1, Math.max(sessions.length - 1, 0))]
        if (next) setRecipient(addressableSessionKey(next))
        return true
      }
      if (key.name === 'k' || key.name === 'up') {
        const next = sessions[Math.max(selectedIndex - 1, 0)]
        if (next) setRecipient(addressableSessionKey(next))
        return true
      }
      if (key.name === 'r') {
        void reload()
        return true
      }
      if ((key.name === 'return' || key.name === 'tab') && selected) {
        setFocus('composer')
        return true
      }
      return true
    },
    [focus, onClose, reload, selected, selectedIndex, sessions, submit, setFocus, setRecipient],
  )

  useEffect(() => {
    onKeyHandlerReady(handleKey)
  }, [handleKey, onKeyHandlerReady])
  useEffect(() => {
    onCaptureChange?.(focus === 'composer')
  }, [focus, onCaptureChange])

  const frame = popoverFrameCells(docked)
  const popW = docked ? width : Math.min(width - 4, 96)
  const popH = docked ? height : Math.min(height - 4, 30)
  const popTop = Math.floor((height - popH) / 2)
  const popLeft = Math.floor((width - popW) / 2)
  const innerW = popW - frame - 2
  const listH = Math.max(popH - 8 - frame, 8)

  return (
    <box
      {...popoverRootProps(docked, { top: popTop, left: popLeft, width: popW, height: popH }, 50)}
      // borderStyle alone turns a border on, so a docked popover passes none.
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border2 })}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={docked ? undefined : ' Cross-session messaging '}
      titleColor={theme.cyan}
      titleAlignment="left"
    >
      {!docked && onDetach ? <PopoverDetachButton theme={theme} onPress={onDetach} /> : null}
      <box height={2} paddingX={1} border={['bottom']} borderStyle="single" borderColor={theme.border} flexDirection="row" alignItems="center">
        <text fg={theme.text} wrapMode="none">
          {sessions.length} reachable
        </text>
        <text fg={theme.dim} wrapMode="none">
          {'  ·  running turns receive live steering'}
        </text>
        <box flexGrow={1} />
        <text fg={loading ? theme.amber : theme.dim} wrapMode="none">
          {loading ? 'refreshing…' : 'all providers'}
        </text>
      </box>

      <scrollbox
        width={popW - frame}
        height={listH}
        scrollY
        backgroundColor={theme.surface}
        scrollbarOptions={{ trackOptions: { foregroundColor: theme.dim, backgroundColor: theme.surface } }}
      >
        <box paddingX={1} flexDirection="column">
          {sessions.length === 0 ? (
            <box paddingTop={1}>
              <text fg={theme.dim} wrapMode="word" width={innerW}>
                {loading ? 'Discovering running and recently active sessions…' : 'No other sessions are reachable right now.'}
              </text>
            </box>
          ) : (
            sessions.map((session, sessionIndex) => {
              const active = sessionIndex === selectedIndex
              return (
                <box
                  key={addressableSessionKey(session)}
                  height={2}
                  paddingX={1}
                  flexDirection="column"
                  backgroundColor={active ? theme.surface3 : theme.surface}
                  {...rowMouse({
                    index: sessionIndex,
                    selected: active,
                    select: () => setRecipient(addressableSessionKey(session)),
                    activate: () => setFocus('composer'),
                  })}
                >
                  <box flexDirection="row">
                    <text fg={active ? theme.cyan : theme.dim} wrapMode="none">
                      {active ? `${icons.g('▸')} ` : '  '}
                    </text>
                    <text fg={active ? theme.text : theme.muted} wrapMode="none">
                      {(session.title || session.name).slice(0, Math.max(innerW - 28, 14))}
                    </text>
                    <box flexGrow={1} />
                    <text fg={getProviderAccent(session.provider)} wrapMode="none">
                      {session.provider.toUpperCase()}
                    </text>
                    <text fg={session.running ? theme.green : theme.dim} wrapMode="none">
                      {session.running ? `  ${icons.g('●')} RUNNING` : '  RECENT'}
                    </text>
                  </box>
                  <text fg={active ? theme.violet : theme.dim} wrapMode="none">
                    {`    ${session.name}${session.providerInstanceId && session.providerInstanceId !== session.provider ? ` · ${session.providerInstanceId}` : ''}`.slice(
                      0,
                      innerW,
                    )}
                  </text>
                </box>
              )
            })
          )}
        </box>
      </scrollbox>

      <box
        height={4}
        paddingX={1}
        paddingTop={1}
        border={['top']}
        borderStyle="single"
        borderColor={focus === 'composer' ? theme.cyan : theme.border}
        flexDirection="column"
      >
        <box flexDirection="row">
          <text fg={theme.dim} wrapMode="none">
            {'to  '}
          </text>
          <text fg={selected ? theme.violet : theme.dim} wrapMode="none">
            {selected?.name ?? 'select a session'}
          </text>
        </box>
        <box flexDirection="row" alignItems="center">
          <text fg={focus === 'composer' ? theme.cyan : theme.dim} wrapMode="none">
            {'message  '}
          </text>
          <box flexGrow={1} backgroundColor={theme.surface2}>
            <input
              focused={focus === 'composer'}
              value={draft}
              maxLength={20_000}
              placeholder="Type a direct handoff…"
              onInput={(value: string) => {
                draftVersion.current++
                setDraft(value)
              }}
              onSubmit={() => {
                void submit()
              }}
            />
          </box>
        </box>
      </box>

      <box height={2} paddingX={1} border={['top']} borderStyle="single" borderColor={theme.border} flexDirection="row" alignItems="center">
        <KeyHints
          theme={theme}
          fg={sending ? theme.amber : theme.dim}
          hint={sending ? 'Sending…' : focus === 'composer' ? 'enter send · esc targets' : 'j/k move · enter compose · r refresh · esc close'}
        />
      </box>
    </box>
  )
}
