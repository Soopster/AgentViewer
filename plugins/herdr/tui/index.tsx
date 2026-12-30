/** @jsxImportSource @opentui/react */
import React, { useEffect, useRef, useState } from 'react'
import { useRenderer } from '@opentui/react'
import type { ScrollBoxRenderable } from '@opentui/core'
import { getAttachBaseUrl } from '../../../lib/tui/remote'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import type { TuiPluginView, TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'
import { createHerdrHttpService } from '../http'
import { herdrStates, targetKey, type HerdrIntent, type HerdrService } from '../../../lib/herdr/types'
import { useHerdr } from '../useHerdr'

function nativeIntent(): HerdrIntent | undefined {
  try {
    const input = JSON.parse(process.env.BRUMBY_HERDR_INTENT ?? 'null')
    if (
      input &&
      typeof input.endpoint === 'string' &&
      typeof input.pane === 'string' &&
      typeof input.terminal === 'string' &&
      ['overview', 'conversation', 'team'].includes(input.view)
    )
      return input
  } catch {
    /* A normal launch does not carry a Herdr target. */
  }
}

const intent = nativeIntent()
const native = () => import('../../../lib/herdr/server').then(({ createHerdrService }) => createHerdrService())
const openService = (base: string | null): HerdrService =>
  base
    ? createHerdrHttpService(undefined, base)
    : {
        sessions: async (...args) => (await native()).sessions(...args),
        agents: async (...args) => (await native()).agents(...args),
        repository: async (...args) => (await native()).repository(...args),
        detail: async (...args) => (await native()).detail(...args),
        preview: async (...args) => (await native()).preview(...args),
        focus: async (...args) => (await native()).focus(...args),
        launch: async (...args) => (await native()).launch(...args),
      }

function HerdrView({
  services,
  theme,
  width,
  height,
  accent,
  close,
  detach,
  registerKeys,
  setCapture,
  focused,
  placement,
  zIndex,
  useState: useScopedState,
}: TuiPluginViewProps) {
  const renderer = useRenderer()
  const [service] = useState(() => openService(getAttachBaseUrl()))
  const view = useHerdr(
    service,
    {
      open: (session) => {
        close()
        services['session-navigation']!.open(session)
      },
    },
    services['workspace-navigation']!,
    useScopedState,
    intent,
    () => {
      if (intent) renderer.destroy()
    },
  )
  const [searching, setSearching] = useState(false)
  const [narrowDetail, setNarrowDetail] = useState(Boolean(intent && intent.view !== 'overview'))
  const [help, setHelp] = useState(false)
  const { selected, section, detail, conversation, busy, stale } = view
  const narrow = width < 78
  const showRoster = !narrow || !narrowDetail || !selected
  const showDetail = !!selected && (!narrow || narrowDetail)
  const tabs = ['terminal', 'conversation', 'team'] as const
  const currentSession = view.sessions.find((session) => session.endpoint === view.endpoint)
  const disabled = busy || stale
  const roster = useRef<ScrollBoxRenderable | null>(null)
  const body = useRef<ScrollBoxRenderable | null>(null)
  const selectedId = selected ? targetKey(selected) : null
  useEffect(() => {
    if (showRoster && selectedId) roster.current?.scrollChildIntoView(selectedId)
  }, [selectedId, showRoster])
  useEffect(() => {
    body.current?.scrollTo(0)
  }, [selectedId, section])

  const move = (direction: number) => {
    const index = view.filtered.findIndex((agent) => selected && targetKey(agent) === targetKey(selected))
    const next = view.filtered[Math.min(view.filtered.length - 1, Math.max(0, index + direction))]
    if (next) view.select(next)
  }
  const cycleSession = () => {
    const index = view.sessions.findIndex((session) => session.endpoint === view.endpoint)
    const next = view.sessions[(index + 1) % view.sessions.length]
    if (next) view.chooseEndpoint(next.endpoint)
  }
  const cycleState = () => {
    const choices = ['', ...herdrStates] as const
    view.setState(choices[(choices.indexOf(view.state) + 1) % choices.length]!)
  }
  const cycleInstance = () => {
    const choices = detail?.conversations ?? []
    const next = choices[(choices.findIndex((choice) => choice.providerInstanceId === view.instance) + 1) % choices.length]
    if (next) view.setInstance(next.providerInstanceId)
  }
  const activate = () => {
    if (section === 'conversation' && conversation) void view.act('transcript')
    if (section === 'team' && conversation && (conversation.runId || (detail?.cwd && !conversation.launchPending))) void view.act('team')
  }
  useEffect(() => {
    setCapture(focused ? (searching ? 'input' : true) : false)
    return () => setCapture(false)
  }, [setCapture, focused, searching])
  useEffect(() => {
    registerKeys((key) => {
      if (!focused) return false
      if (searching) {
        if (key.name === 'escape' || key.name === 'return') {
          setSearching(false)
          return true
        }
        return false
      }
      if (help) {
        if (key.name === 'escape' || key.sequence === '?') setHelp(false)
        return true
      }
      if (key.ctrl || key.meta || key.option) return false
      if (key.name === 'escape') {
        if (narrowDetail && narrow) setNarrowDetail(false)
        else close()
      } else if (key.sequence === '?') setHelp(true)
      else if (key.name === '/' || key.sequence === '/') setSearching(true)
      else if (key.name === 'up' || key.name === 'k') move(-1)
      else if (key.name === 'down' || key.name === 'j') move(1)
      else if (key.name === 'pageup' || key.name === 'pagedown') {
        const panel = showDetail ? body.current : roster.current
        panel?.scrollBy(key.name === 'pageup' ? -1 : 1, 'viewport')
      } else if (key.name === 's') cycleSession()
      else if (key.name === 't') cycleState()
      else if (key.name === 'r') view.refresh()
      else if (key.name === 'i') cycleInstance()
      else if (key.name === 'f') void view.act('focus')
      else if (key.name === 'g') void view.act('git')
      else if (key.name === 'left' || key.name === 'right') {
        view.setSection(tabs[(tabs.indexOf(section) + (key.name === 'right' ? 1 : 2)) % tabs.length]!)
        setNarrowDetail(true)
      } else if (key.name === 'return') {
        if (narrow && !narrowDetail) setNarrowDetail(true)
        else if (!disabled) activate()
      } else return false
      return true
    })
    return () => registerKeys(null)
  })
  const button = (label: string, action: () => void, inactive = false) => (
    <text
      fg={inactive ? theme.dim : accent}
      onMouseDown={
        inactive
          ? undefined
          : (event) => {
              event.stopPropagation()
              action()
            }
      }
    >
      {label}
    </text>
  )
  const frameWidth = placement === 'overlay' ? Math.max(20, Math.min(114, width - 4)) : width
  const frameHeight = placement === 'overlay' ? Math.max(10, Math.min(37, height - 3)) : height
  return (
    <box
      position={placement === 'overlay' ? 'absolute' : 'relative'}
      left={placement === 'overlay' ? Math.max(0, Math.floor((width - frameWidth) / 2)) : undefined}
      top={placement === 'overlay' ? Math.max(0, Math.floor((height - frameHeight) / 2)) : undefined}
      zIndex={zIndex}
      width={frameWidth}
      height={frameHeight}
      border={placement === 'overlay'}
      borderColor={accent}
      backgroundColor={theme.bg}
      flexDirection="column"
      paddingX={1}
    >
      <box flexDirection="row" justifyContent="space-between" height={1} flexShrink={0}>
        <text fg={accent}>
          <b>Herdr agents</b>
        </text>
        <box flexDirection="row" gap={2}>
          {detach && button('Window', detach)}
          {button('Close', close)}
        </box>
      </box>
      <box flexDirection="row" gap={2} height={1} flexShrink={0}>
        {button(`Session ${currentSession?.name ?? '—'}`, cycleSession)}
        {button(view.state || 'All states', cycleState)}
        {button('Refresh', view.refresh)}
      </box>
      {searching ? (
        <box flexDirection="row" gap={1} height={1} flexShrink={0}>
          <text fg={accent}>Find agent</text>
          <input flexGrow={1} focused={focused} value={view.query} onInput={view.setQuery} />
        </box>
      ) : (
        <box height={1} flexShrink={0}>
          {button(view.query ? `/ ${view.query}` : '/ Find agent', () => setSearching(true))}
        </box>
      )}
      {(view.error || view.notice) && (
        <text height={1} truncate fg={theme.dim}>
          {view.error && stale && view.filtered.length ? `Stale · ${view.error}` : (view.error ?? view.notice)}
        </text>
      )}
      {help ? (
        <box flexGrow={1} flexDirection="column" paddingTop={1}>
          <text fg={accent}>
            <b>Herdr shortcuts</b>
          </text>
          <text fg={theme.text}>{'s Session   t State   / Search   r Refresh'}</text>
          <text fg={theme.text}>{'↑↓ Select    ←→ Details   i Provider instance'}</text>
          <text fg={theme.text}>{'f Focus   g Git review   Enter Open'}</text>
          <text fg={theme.text}>{'PgUp/PgDn Scroll   Esc Back or close'}</text>
        </box>
      ) : (
        <box flexGrow={1} minHeight={0} flexDirection="row" gap={2}>
          {showRoster && (
            <scrollbox ref={roster} width={showDetail ? Math.max(20, Math.floor(frameWidth / 3)) : '100%'} height="100%">
              {!view.filtered.length && <text fg={theme.dim}>{view.loading ? 'Connecting to Herdr…' : 'No matching agents.'}</text>}
              {[...view.groups].map(([workspace, agents]) => (
                <box key={workspace} flexDirection="column">
                  <text fg={theme.dim} truncate>
                    {workspace}
                  </text>
                  {agents.map((agent) => {
                    const active = selected && targetKey(agent) === targetKey(selected)
                    return (
                      <text
                        key={targetKey(agent)}
                        id={targetKey(agent)}
                        fg={active ? accent : theme.text}
                        truncate
                        onMouseDown={() => {
                          view.select(agent)
                          setNarrowDetail(true)
                        }}
                      >
                        {active ? '› ' : '  '}
                        {agent.title} · {agent.state}
                      </text>
                    )
                  })}
                </box>
              ))}
            </scrollbox>
          )}
          {showDetail && (
            <box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="column">
              <text fg={accent} truncate>
                {selected.title} · {selected.state}
              </text>
              {selected.cwd && (
                <text fg={theme.dim} truncate>
                  {selected.cwd}
                </text>
              )}
              <box flexDirection="row" height={1} flexShrink={0} gap={1}>
                {narrow && button('Back', () => setNarrowDetail(false))}
                {tabs.map((tab) => (
                  <text key={tab} fg={tab === section ? accent : theme.text} onMouseDown={() => view.setSection(tab)}>
                    {tab}
                  </text>
                ))}
              </box>
              <box flexDirection="row" height={1} flexShrink={0} gap={2}>
                {button('Focus pane', () => void view.act('focus'), disabled)}
                {button('Git review', () => void view.act('git'), disabled || !selected.cwd)}
              </box>
              <scrollbox ref={body} flexGrow={1} minHeight={0}>
                {section === 'terminal' ? (
                  <text fg={theme.text}>{view.previewError ?? view.previewText ?? 'Loading terminal preview…'}</text>
                ) : (
                  <box flexDirection="column">
                    <text fg={theme.dim} wrapMode="word">
                      {view.detailError ??
                        detail?.conversationError ??
                        (!detail
                          ? 'Looking up the provider conversation…'
                          : !detail.conversations.length
                            ? 'No matching Codex, Claude Code, or OpenCode conversation.'
                            : '')}
                    </text>
                    {detail &&
                      detail.conversations.length > 1 &&
                      button(conversation ? `Instance · ${conversation.instanceLabel}` : 'Choose provider instance', cycleInstance)}
                    {conversation && (
                      <>
                        <text fg={theme.dim} truncate>
                          {conversation.instanceLabel} · {conversation.sessionId}
                        </text>
                        {section === 'conversation'
                          ? button('Open transcript', activate, disabled)
                          : button(
                              conversation.runId ? 'Open team' : conversation.launchPending ? 'Team launch pending' : 'Create team',
                              activate,
                              disabled || (!conversation.runId && (!detail?.cwd || conversation.launchPending)),
                            )}
                      </>
                    )}
                  </box>
                )}
              </scrollbox>
            </box>
          )}
        </box>
      )}
      <box height={1} flexShrink={0}>
        {button('? Help', () => setHelp(!help))}
      </box>
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'herdr',
  views: { herdr: HerdrView },
}
