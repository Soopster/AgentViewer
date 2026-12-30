/** @jsxImportSource @opentui/react */
// A list panel in the terminal: rows, a search line and the panel's actions.
import { SpanText } from '../SpanText'
import { useEffect, useRef, useState } from 'react'
import type { PanelAction, PanelDocument, PanelId } from '../../../lib/panels/types'
import { fitText, KeyHints, MODAL_CONTENT_Z_INDEX, popoverFrameCells, popoverRootProps } from './sdk'
import type { TuiPluginViewProps } from './pluginTypes'

const REFRESH_MS = 3000
const SEARCH: PanelAction = { id: 'search', key: '/', label: 'search', input: 'Search' }

export function PanelView({ panel, services, theme, accent, width, height, placement, registerKeys, close }: TuiPluginViewProps & { panel: PanelId }) {
  const service = services.panels
  const session = services.session?.session
  const target = {
    panel,
    cwd: services.repository?.cwd ?? session?.cwd ?? null,
    session: session?.provider
      ? {
          provider: session.provider,
          sessionId: session.sessionId,
          providerInstanceId: session.providerInstanceId,
          title: session.customTitle || session.summary || session.firstPrompt,
        }
      : null,
  }
  const [document, setDocument] = useState<PanelDocument | null>(null)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const [open, setOpen] = useState<number | null>(null)
  const [typing, setTyping] = useState<{ action: PanelAction; value: string; id?: string } | null>(null)
  const [armed, setArmed] = useState<string | null>(null)
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null)
  const [tick, setTick] = useState(0)
  const latest = useRef(target)
  latest.current = target

  const fail = (error: unknown) => setStatus({ text: error instanceof Error ? error.message : String(error), bad: true })

  useEffect(() => {
    if (!service) return undefined
    let live = true
    service.read({ ...latest.current, query }).then(
      (next) => {
        if (live) setDocument(next)
      },
      (error) => {
        if (live) fail(error)
      },
    )
    return () => {
      live = false
    }
  }, [service, panel, query, tick, target.cwd, target.session?.sessionId])

  const busy = document?.note.startsWith('Indexing ')
  useEffect(() => {
    if (!busy) return undefined
    const timer = setTimeout(() => setTick((value) => value + 1), REFRESH_MS)
    return () => clearTimeout(timer)
  }, [busy, document])

  const rows = document?.rows ?? []
  const at = Math.min(cursor, Math.max(rows.length - 1, 0))
  const run = (action: string, id?: string, value?: string) => {
    setStatus({ text: 'Working…' })
    service?.act({ ...latest.current, action, id, value }).then((text) => {
      setStatus({ text })
      setTick((n) => n + 1)
    }, fail)
  }
  const start = (action: PanelAction) => {
    const id = action.row ? rows[at]?.id : undefined
    if (action.row && !id) return
    if (action.confirm && armed !== `${action.id}:${id ?? ''}`) {
      setArmed(`${action.id}:${id ?? ''}`)
      setStatus({ text: `${action.confirm} Press ${action.key} again.` })
      return
    }
    setArmed(null)
    if (action.input) {
      setStatus(null)
      setTyping({ action, value: action.id === 'search' ? query : '', id })
      return
    }
    run(action.id, id)
  }

  useEffect(() => {
    registerKeys((key) => {
      if (typing) {
        if (key.name === 'escape') setTyping(null)
        else if (key.name === 'return') {
          setTyping(null)
          if (typing.action.id === 'search') {
            setQuery(typing.value)
            setCursor(0)
          } else if (typing.value.trim()) run(typing.action.id, typing.id, typing.value)
        } else if (key.name === 'backspace') setTyping((previous) => previous && { ...previous, value: previous.value.slice(0, -1) })
        else if (!key.ctrl && !key.meta && key.sequence && key.sequence >= ' ' && key.sequence !== '\x7f')
          setTyping((previous) => previous && { ...previous, value: previous.value + key.sequence })
        return true
      }
      if (key.name === 'escape' || key.sequence === 'q') {
        if (open !== null) setOpen(null)
        else close()
        return true
      }
      const down = key.name === 'down' || key.sequence === 'j'
      if (down || key.name === 'up' || key.sequence === 'k') {
        setArmed(null)
        if (open !== null) setOpen(Math.max(open + (down ? 3 : -3), 0))
        else setCursor(Math.max(Math.min(at + (down ? 1 : -1), rows.length - 1), 0))
        return true
      }
      if (key.name === 'return') {
        if (rows[at]?.body) setOpen(open === null ? 0 : null)
        return true
      }
      if (key.sequence === 'o' && rows[at]?.ref) {
        const { messageUuid, ...ref } = rows[at].ref
        services['session-navigation']?.open(ref, messageUuid)
        close()
        return true
      }
      const action = [SEARCH, ...(document?.actions ?? [])].find((entry) => entry.key === key.sequence)
      if (action) {
        start(action)
        return true
      }
      return placement === 'overlay'
    })
    return () => registerKeys(null)
  })

  const docked = placement !== 'overlay'
  const popW = docked ? width : Math.min(width - 4, 120)
  const popH = docked ? height : Math.min(height - 2, 40)
  const innerW = Math.max(popW - popoverFrameCells(docked) - 2, 20)
  const bodyRows = Math.max(popH - popoverFrameCells(docked) - 5, 3)
  const perRow = 2
  const visible = Math.max(Math.floor(bodyRows / perRow), 1)
  const first = Math.max(Math.min(at - Math.floor(visible / 2), rows.length - visible), 0)
  const bodyLines =
    open === null ? [] : (rows[at]?.body ?? '').split('\n').flatMap((line) => (line.length ? (line.match(new RegExp(`.{1,${innerW}}`, 'g')) ?? ['']) : ['']))
  const hint = [
    ...(document?.actions ?? []).map((action) => `${action.key} ${action.label.toLowerCase()}`),
    '/ search',
    'o open session',
    '⏎ read',
    'esc close',
  ].join(' · ')

  return (
    <box
      id={panel}
      {...popoverRootProps(
        docked,
        { top: Math.max(Math.floor((height - popH) / 2), 0), left: Math.max(Math.floor((width - popW) / 2), 0), width: popW, height: popH },
        MODAL_CONTENT_Z_INDEX,
      )}
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border2 })}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={docked ? undefined : ` ${document?.title ?? 'Loading…'} `}
      titleColor={accent}
    >
      <box paddingX={1} height={2} flexDirection="column">
        <text fg={theme.muted} wrapMode="none">
          {fitText(document?.note ?? 'Loading…', innerW)}
        </text>
        <text fg={typing ? theme.text : status?.bad ? theme.red : theme.amber} wrapMode="none">
          {fitText(typing ? `${typing.action.input}: ${typing.value}▏` : (status?.text ?? (query ? `Search: ${query}` : '')), innerW)}
        </text>
      </box>
      <box paddingX={1} flexDirection="column" height={bodyRows}>
        {open !== null
          ? bodyLines
              .slice(Math.min(open, Math.max(bodyLines.length - bodyRows, 0)))
              .slice(0, bodyRows)
              .map((line, index) => (
                <text key={index} fg={theme.text} wrapMode="none">
                  {line || ' '}
                </text>
              ))
          : rows.slice(first, first + visible).map((row, index) => {
              const selected = first + index === at
              return (
                <box
                  key={row.id}
                  id={`panel-row:${first + index}`}
                  height={perRow}
                  flexDirection="column"
                  backgroundColor={selected ? theme.surface3 : theme.surface}
                  onMouseDown={() => {
                    setCursor(first + index)
                    if (selected && row.body) setOpen(0)
                  }}
                >
                  <SpanText wrapMode="none" selectable={false}>
                    <span fg={theme.cyan}>{selected ? '▎ ' : '  '}</span>
                    <span fg={theme.text}>{fitText(row.label, Math.max(innerW - 4 - (row.right?.length ?? 0), 8))}</span>
                    <span fg={theme.muted}>{row.right ? `  ${row.right}` : ''}</span>
                  </SpanText>
                  <text fg={theme.dim} wrapMode="none" selectable={false}>{`  ${fitText(row.detail ?? '', innerW - 2)}`}</text>
                </box>
              )
            })}
      </box>
      <box flexGrow={1} />
      <box paddingX={1} height={1} backgroundColor={theme.surface2}>
        <KeyHints hint={hint} theme={theme} fg={theme.dim} width={innerW} />
      </box>
    </box>
  )
}
