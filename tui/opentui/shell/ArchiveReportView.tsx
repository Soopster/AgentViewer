/** @jsxImportSource @opentui/react */
// The terminal view of an archive report, shared by the plugins that read one:
// report tabs, a time range, project scope, and rows that open their session.
import { SpanText } from '../SpanText'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent, ScrollBoxRenderable } from '@opentui/core'
import { setColorBlindSafe } from '../../../lib/archive/colors'
import { scanLabel, reportCsv, reportMarkdown } from '../../../lib/archive/format'
import { reportLines, type LineTone } from '../../../lib/archive/lines'
import {
  ARCHIVE_RANGES,
  RANGE_DAYS,
  RANGE_LABELS,
  type ArchiveControl,
  type ArchiveDocument,
  type ArchiveRange,
  type ArchiveRef,
  type ArchiveReportId,
  type ArchiveRequest,
} from '../../../lib/archive/types'
import type { TuiThemePalette } from '../../theme'
import { popoverFrameCells, popoverRootProps } from '../dockedPopover'
import { MODAL_CONTENT_Z_INDEX } from '../layers'
import { ListScrollbar } from '../app/overlays/ListScrollbar'
import { ClickableTabs, KeyHints, useKeyDispatch, wheelKeys } from '../mouseKeys'
import { fitText } from '../textLayout'
import { ShortcutHelp } from './ShortcutHelp'
import type { TuiPluginViewProps } from './pluginTypes'

const SCAN_POLL_MS = 1_500
const CONTROL_KEYS: Record<string, string> = { metric: 't', group: 'g', project: 'P', provider: 'p', model: 'm', automation: 'i', measure: 'v' }
const SHORTCUTS = [
  {
    title: 'Navigate',
    rows: [
      ['↑ / ↓, wheel', 'Scroll report'],
      ['PgUp / PgDn', 'Scroll one page'],
      ['Home / End', 'Go to the top or bottom'],
      ['j / k', 'Select the next or previous report row'],
      ['Tab / Shift+Tab', 'Move between filters and report rows'],
      ['Enter', 'Open the selected filter, row, or session'],
    ],
  },
  {
    title: 'Change report',
    rows: [
      ['← / →, 1–9', 'Switch views'],
      ['s / S', 'Switch Analytics sections'],
      ['r', 'Cycle date range'],
      ['[ / ]', 'Move date range earlier or later'],
      ['a', 'Toggle this project'],
      ['R / F', 'Refresh changed sessions / re-read all'],
      ['b', 'Colour-blind safe chart colours'],
    ],
  },
  {
    title: 'Use results',
    rows: [
      ['o', 'Open the selected session'],
      ['y / Y', 'Copy Markdown or CSV'],
      ['c', 'Add the report to the composer'],
      ['Esc', 'Close the current menu or report'],
    ],
  },
] as const

function primaryClick(action: () => void) {
  return (event: MouseEvent) => {
    if (event.button === 0) {
      event.stopPropagation()
      action()
    }
  }
}

function toneColor(theme: TuiThemePalette, accent: string, tone: LineTone): string {
  if (tone.startsWith('#')) return tone
  if (tone === 'border') return theme.border2
  if (tone === 'good') return theme.green
  if (tone === 'warn') return theme.amber
  if (tone === 'bad') return theme.red
  if (tone === 'dim') return theme.dim
  if (tone === 'muted') return theme.muted
  if (tone === 'accent') return theme.cyan
  if (tone === 'heading') return accent
  return theme.text
}

// Stable: a literal here is a new object each render, and the read effect depends on it.
const NO_CHOICES: Record<string, string> = {}
const NONE_OPENED: string[] = []

export function ArchiveReportView({
  report,
  services,
  theme,
  accent,
  width,
  height,
  placement,
  registerKeys,
  close,
  useState: useScoped,
  header,
}: TuiPluginViewProps & { report: ArchiveReportId; header?: React.ReactNode }) {
  const dispatch = useKeyDispatch()
  const service = services.archive
  const cwd = services.repository?.cwd ?? services.session?.session?.cwd ?? null
  const [view, setView] = useScoped<string>('view', '')
  const [range, setRange] = useScoped<ArchiveRange>('range', '30d')
  const [scoped, setScoped] = useScoped<boolean>('scoped', false)
  const [choices, setChoices] = useScoped<Record<string, string>>('choices', NO_CHOICES)
  const [opened, setOpened] = useScoped<string[]>('opened', NONE_OPENED)
  const [custom, setCustom] = useScoped<{ from: string; to: string } | null>('window', null)
  const [asking, setAsking] = useState<'confirm' | 'running' | null>(null)
  const [safeColors, setSafeColors] = useScoped<boolean>('safeColors', false)
  setColorBlindSafe(safeColors)
  const session = services.session?.session ?? null
  const sessionRef = report === 'session' && session?.provider ? { provider: session.provider, sessionId: session.sessionId } : null
  const [document, setDocument] = useState<ArchiveDocument | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [cursor, setCursor] = useState<number | string | null>(null)
  const [top, setTop] = useState(0)
  const [picker, setPicker] = useState<{ id: string; index: number; top: number } | null>(null)
  const [help, setHelp] = useState(false)
  // The path filter being typed on Recent edits; null when not typing.
  const [typing, setTyping] = useState<string | null>(null)
  const helpScroll = useRef<ScrollBoxRenderable | null>(null)
  const serviceRef = useRef(service)
  serviceRef.current = service
  // `provider` and `model` filter the records; every other choice belongs to the report.
  const request: ArchiveRequest = {
    report,
    view: view || undefined,
    range,
    cwd: scoped ? cwd : null,
    session: sessionRef,
    from: custom?.from,
    to: custom?.to,
    provider: (choices.provider || null) as ArchiveRequest['provider'],
    model: choices.model || null,
    options: choices,
  }

  useEffect(() => {
    if (!serviceRef.current) return undefined
    const controller = new AbortController()
    serviceRef.current
      .read(request, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) {
          setDocument(next)
          setError(null)
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause))
      })
    return () => controller.abort()
  }, [report, view, range, scoped, cwd, choices, custom, sessionRef?.sessionId, tick])

  // While a scan is running the report grows; read it again until it settles.
  useEffect(() => {
    if (!document?.scan.running) return undefined
    const timer = setTimeout(() => setTick((value) => value + 1), SCAN_POLL_MS)
    return () => clearTimeout(timer)
  }, [document])

  useEffect(() => {
    setCursor(null)
    setTop(0)
  }, [view, range, scoped, custom])

  const docked = placement !== 'overlay'
  const popW = docked ? width : Math.min(width - 4, 140)
  const popH = docked ? height : Math.min(height - 2, 48)
  const innerW = Math.max(popW - popoverFrameCells(docked) - 2, 1)
  const reportWidth = Math.max(innerW - 1, 20)
  const bodyRows = Math.max(popH - popoverFrameCells(docked) - 5 - (header ? 1 : 0), 1)
  const lines = useMemo(() => (document ? reportLines(document, reportWidth, new Set(opened)) : []), [document, reportWidth, opened, safeColors])
  const selectable = useMemo(() => lines.flatMap((line, index) => (line.ref || line.control || line.toggle ? [index] : [])), [lines])
  const maxTop = Math.max(lines.length - bodyRows, 0)
  const first = Math.min(top, maxTop)

  const scrollTo = (index: number) => {
    const next = Math.max(0, Math.min(index, maxTop))
    if (typeof cursor === 'number' && (cursor < next || cursor >= next + bodyRows)) setCursor(null)
    setTop(next)
  }
  const selectRow = (index: number) => {
    setCursor(index)
    if (index < first) setTop(index)
    else if (index >= first + bodyRows) setTop(Math.min(index - bodyRows + 1, maxTop))
  }
  const move = (step: number) => {
    const at = typeof cursor === 'number' ? selectable.indexOf(cursor) : -1
    const next =
      at >= 0 ? selectable[at + step] : step > 0 ? selectable.find((index) => index >= first) : selectable.findLast((index) => index < first + bodyRows)
    if (next === undefined) scrollTo(first + step)
    else selectRow(next)
  }

  const open = (ref: ArchiveRef | undefined) => {
    const navigation = services['session-navigation']
    if (!ref || !navigation) return
    if (placement === 'overlay') close()
    navigation.open({ provider: ref.provider, sessionId: ref.sessionId, providerInstanceId: ref.providerInstanceId }, ref.messageUuid)
  }

  const views = document?.views ?? []
  const viewIndex = Math.max(
    views.findIndex((entry) => entry.id === document?.view),
    0,
  )
  const stepView = (step: number) => {
    if (views.length) setView(views[(viewIndex + step + views.length) % views.length].id)
  }

  const controls = document?.controls ?? []
  // Panel controls are rows of their panel; the toolbar keeps the report-wide ones.
  const inPanels = new Set(document?.blocks.flatMap((block) => block.controls ?? []) ?? [])
  const toolbar = controls.filter((control) => !inPanels.has(control.id))
  const rangeControl = { id: 'range', label: 'Date range', value: range, options: ARCHIVE_RANGES.map((id) => ({ id, label: RANGE_LABELS[id] })) }
  const filters = report === 'session' ? toolbar : [rangeControl, ...toolbar]
  const rangeLabel = custom ? `${custom.from.slice(5)} – ${custom.to.slice(5)}` : RANGE_LABELS[range]
  const toolbarSpace = innerW - (report === 'session' ? 0 : rangeLabel.length + 7)
  const labelSpace = toolbar.reduce((cells, control) => cells + control.label.length + 7 + (CONTROL_KEYS[control.id] ? 2 : 0), 0)
  const filterValueWidth = Math.max(2, Math.min(14, Math.floor((toolbarSpace - labelSpace) / Math.max(toolbar.length, 1))))
  const targets: (number | string)[] = [...filters.map((filter) => filter.id), ...selectable]
  const focusNext = (direction: number) => {
    if (!targets.length) return
    const at = cursor === null ? -1 : targets.indexOf(cursor)
    const next = targets[at < 0 ? (direction > 0 ? 0 : targets.length - 1) : (at + direction + targets.length) % targets.length]!
    if (typeof next === 'number') selectRow(next)
    else setCursor(next)
  }
  const choose = (id: string, value: string) => {
    if (id === 'range') {
      setCustom(null)
      setRange(value as ArchiveRange)
    } else if ((choices[id] ?? '') !== value) {
      setChoices((previous) => ({ ...previous, [id]: value }))
      if (id === 'provider' || id === 'project' || id === 'model') setTop(0)
    }
    setPicker(null)
  }
  const pickerRows = Math.max(1, Math.min(12, popH - 6))
  const picked = picker && (picker.id === 'range' ? rangeControl : controls.find((entry) => entry.id === picker.id))
  const beginPick = (control: ArchiveControl) => {
    const index = Math.max(
      0,
      control.options.findIndex((option) => option.id === control.value),
    )
    setPicker({ id: control.id, index, top: Math.max(0, index - pickerRows + 1) })
  }
  const movePick = (index: number) => {
    if (!picked || !picker) return
    const next = Math.max(0, Math.min(index, picked.options.length - 1))
    setPicker({ ...picker, index: next, top: Math.max(next - pickerRows + 1, Math.min(next, picker.top)) })
  }
  const step = (control: ArchiveControl, by = 1) => {
    const at = control.options.findIndex((option) => option.id === control.value)
    const next = control.options[(at + by + control.options.length) % control.options.length]
    if (next) choose(control.id, next.id)
  }
  const activate = (index: number) => {
    const line = lines[index]
    const control = controls.find((entry) => entry.id === line?.control)
    if (control) beginPick(control)
    else if (line?.toggle)
      setOpened((previous) => (previous.includes(line.toggle!) ? previous.filter((id) => id !== line.toggle) : [...previous, line.toggle!]))
    else open(line?.ref)
  }
  const nextRange = () => {
    setCustom(null)
    setRange((value) => ARCHIVE_RANGES[(ARCHIVE_RANGES.indexOf(value) + 1) % ARCHIVE_RANGES.length])
  }
  // `[` and `]` move the window back and forward by its own length.
  const shift = (by: number) => {
    if (range === 'all') return
    const length = RANGE_DAYS[range]
    const end = new Date(`${custom?.to ?? new Date().toLocaleDateString('sv-SE')}T12:00:00`)
    end.setDate(end.getDate() + by * length)
    if (end.toLocaleDateString('sv-SE') >= new Date().toLocaleDateString('sv-SE')) {
      setCustom(null)
      return
    }
    const start = new Date(end)
    start.setDate(start.getDate() - (length - 1))
    setCustom({ from: start.toLocaleDateString('sv-SE'), to: end.toLocaleDateString('sv-SE') })
  }
  const insights = report === 'session' || (report === 'quality' && (document?.view === 'insights' || document?.view === 'friction'))
  const generate = () => {
    if (asking !== 'confirm') {
      setAsking('confirm')
      return
    }
    setAsking('running')
    void serviceRef.current
      ?.insight(request)
      .then(({ id }) => {
        setChoices((previous) => ({ ...previous, insight: id }))
        setTick((value) => value + 1)
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setAsking(null))
  }

  useEffect(() => {
    registerKeys((key) => {
      if (help) {
        const scroll = helpScroll.current
        if (key.name === 'escape' || key.sequence === '?') setHelp(false)
        else if (key.name === 'home') scroll?.scrollTo(0)
        else if (key.name === 'end' && scroll) scroll.scrollTo(scroll.scrollHeight)
        else if (key.name === 'pagedown' || key.name === 'pageup') scroll?.scrollBy((key.name === 'pagedown' ? 1 : -1) * (scroll.viewport.height || 1))
        else if (key.name === 'down' || key.sequence === 'j') scroll?.scrollBy(1)
        else if (key.name === 'up' || key.sequence === 'k') scroll?.scrollBy(-1)
        return true
      }
      if (typing !== null) {
        const apply = (path: string) => {
          setChoices((previous) => ({ ...previous, path, page: '1' }))
          setTop(0)
          setCursor(null)
        }
        if (key.name === 'escape') {
          setTyping(null)
          apply('')
        } else if (key.name === 'return') {
          setTyping(null)
          apply(typing)
        } else if (key.name === 'backspace') setTyping(typing.slice(0, -1))
        else if (!key.ctrl && !key.meta && key.sequence && key.sequence >= ' ' && key.sequence !== '\x7f') setTyping(typing + key.sequence)
        return true
      }
      if (picker && picked) {
        if (key.name === 'escape') setPicker(null)
        else if (key.name === 'return' || key.name === 'space') {
          const option = picked.options[picker.index]
          if (option) choose(picker.id, option.id)
        } else if (key.name === 'home') movePick(0)
        else if (key.name === 'end') movePick(picked.options.length - 1)
        else if (key.name === 'pagedown') movePick(picker.index + pickerRows)
        else if (key.name === 'pageup') movePick(picker.index - pickerRows)
        else if (key.name === 'down' || key.sequence === 'j' || (key.name === 'tab' && !key.shift)) movePick(picker.index + 1)
        else if (key.name === 'up' || key.sequence === 'k' || (key.name === 'tab' && key.shift)) movePick(picker.index - 1)
        return true
      }
      if (key.name === 'escape' || key.sequence === 'q') {
        close()
        return true
      }
      if (key.sequence === '?') {
        setHelp(true)
        return true
      }
      if (key.sequence === '/' && report === 'edits') {
        setTyping(choices.path ?? '')
        return true
      }
      if (key.name === 'down') {
        scrollTo(first + 1)
        return true
      }
      if (key.name === 'up') {
        scrollTo(first - 1)
        return true
      }
      if (key.sequence === 'j') {
        move(1)
        return true
      }
      if (key.sequence === 'k') {
        move(-1)
        return true
      }
      if (key.name === 'pagedown') {
        scrollTo(first + bodyRows)
        return true
      }
      if (key.name === 'pageup') {
        scrollTo(first - bodyRows)
        return true
      }
      if (key.name === 'home') {
        scrollTo(0)
        return true
      }
      if (key.name === 'end') {
        scrollTo(maxTop)
        return true
      }
      if (key.name === 'tab') {
        focusNext(key.shift ? -1 : 1)
        return true
      }
      if (key.name === 'right') {
        stepView(1)
        return true
      }
      if (key.name === 'left') {
        stepView(-1)
        return true
      }
      if (/^[1-9]$/.test(key.sequence) && views[Number(key.sequence) - 1]) {
        setView(views[Number(key.sequence) - 1].id)
        return true
      }
      if (key.sequence === 'r') {
        nextRange()
        return true
      }
      if (key.sequence === '[') {
        shift(-1)
        return true
      }
      if (key.sequence === ']') {
        shift(1)
        return true
      }
      if (key.sequence === 'G' && insights && asking !== 'running') {
        generate()
        return true
      }
      if (asking === 'confirm') setAsking(null)
      if (key.sequence === 'o' && typeof cursor === 'number' && lines[cursor]?.ref) {
        open(lines[cursor].ref)
        return true
      }
      const control = toolbar.find((entry) => CONTROL_KEYS[entry.id] === key.sequence)
      if (control) {
        step(control)
        return true
      }
      if (key.sequence === 'a' && cwd) {
        setScoped((value) => !value)
        return true
      }
      if (key.sequence === 'b') {
        setSafeColors((value) => !value)
        return true
      }
      if (key.sequence === 'R' || key.sequence === 'F') {
        void serviceRef.current?.rescan(key.sequence === 'F').then(() => setTick((value) => value + 1))
        return true
      }
      if (key.sequence === 'y' && document && services.clipboard) {
        void services.clipboard.write(reportMarkdown(document, 200)).then(() => services.notices?.show('info', 'Report copied as Markdown'))
        return true
      }
      if (key.sequence === 'Y' && document && services.clipboard) {
        void services.clipboard.write(reportCsv(document)).then(() => services.notices?.show('info', 'Report copied as CSV'))
        return true
      }
      if (key.sequence === 'c' && document && services.composer?.appendPrompt) {
        if (placement === 'overlay') close()
        services.composer.appendPrompt(`${reportMarkdown(document, 25)}\nWhat should I change based on this report?`, 'Report added to the composer')
        return true
      }
      if (key.name === 'return' || key.name === 'space') {
        if (typeof cursor === 'number') activate(cursor)
        else if (cursor !== null) {
          const filter = filters.find((entry) => entry.id === cursor)
          if (filter) beginPick(filter)
        }
        return true
      }
      if (header && (key.sequence === 's' || key.sequence === 'S')) return false
      return placement === 'overlay'
    })
    return () => registerKeys(null)
  })

  const navigationHints = [
    '↑/↓ scroll',
    '? help',
    ...(targets.length ? ['tab focus', '⏎ open'] : []),
    'pgup/pgdn page',
    ...(views.length > 1 ? ['←/→ view'] : []),
    'esc close',
  ].join(' · ')
  const hints = [
    ...(report === 'edits' ? [typing !== null ? `path: ${typing}▏ ⏎ apply · esc clear` : `/ filter path${choices.path ? ` (${choices.path})` : ''}`] : []),
    ...(cwd && report !== 'session' ? [`a ${scoped ? 'all projects' : 'this project'}`] : []),
    ...(report !== 'session' && range !== 'all' ? ['[/] earlier·later'] : []),
    ...(insights ? [asking === 'confirm' ? 'G again to spend usage' : asking === 'running' ? 'asking the model…' : 'G generate'] : []),
    'R refresh · F re-read all',
    ...(services.clipboard ? ['y copy · Y csv'] : []),
    ...(services.composer?.appendPrompt ? ['c ask'] : []),
  ].join(' · ')
  const title = document?.title ?? 'Reading sessions…'

  return (
    <box
      id={`archive-${report}`}
      {...popoverRootProps(
        docked,
        { top: Math.max(Math.floor((height - popH) / 2), 0), left: Math.max(Math.floor((width - popW) / 2), 0), width: popW, height: popH },
        MODAL_CONTENT_Z_INDEX,
      )}
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border2 })}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={docked ? undefined : ` ${title} `}
      titleColor={accent}
    >
      {header}
      <box paddingX={1} height={1} backgroundColor={theme.surface2}>
        {views.length ? (
          <ClickableTabs
            tabs={views.map((entry) => entry.label)}
            active={viewIndex}
            theme={theme}
            onSelect={(index) => setView(views[index].id)}
            width={innerW}
            activeFg={accent}
            inactiveFg={theme.muted}
          />
        ) : (
          <text fg={theme.dim}> </text>
        )}
      </box>
      <box paddingX={1} height={1}>
        <text fg={theme.dim} wrapMode="none">
          {fitText(document ? `${document.subtitle} · ${scanLabel(document)}` : ' ', innerW)}
        </text>
      </box>
      <box paddingX={1} height={1} flexDirection="row" overflow="hidden">
        {report === 'session' ? null : (
          <>
            <text fg={theme.dim} wrapMode="none">
              r{' '}
            </text>
            <text
              id="archive-control:range"
              fg={cursor === 'range' ? theme.cyan : theme.text}
              bg={cursor === 'range' ? theme.surface3 : undefined}
              wrapMode="none"
              selectable={false}
              onMouseDown={primaryClick(() => {
                setCursor('range')
                beginPick(rangeControl)
              })}
            >
              {`[${rangeLabel} ▾] `}
            </text>
          </>
        )}
        {toolbar.map((control) => (
          <box key={control.id} flexDirection="row">
            <text fg={theme.dim} wrapMode="none">
              {CONTROL_KEYS[control.id] ? `${CONTROL_KEYS[control.id]} ` : ''}
            </text>
            <text
              id={`archive-control:${control.id}`}
              fg={cursor === control.id ? theme.cyan : theme.text}
              bg={cursor === control.id ? theme.surface3 : undefined}
              wrapMode="none"
              selectable={false}
              onMouseDown={primaryClick(() => {
                setCursor(control.id)
                beginPick(control)
              })}
            >
              {`[${control.label}: ${fitText(control.options.find((option) => option.id === control.value)?.label ?? 'All', filterValueWidth)} ▾] `}
            </text>
          </box>
        ))}
      </box>
      <box paddingX={1} flexDirection="row" height={bodyRows} flexShrink={0} {...wheelKeys(dispatch, (direction) => scrollTo(first + direction * 3))}>
        <box flexDirection="column" flexGrow={1} minWidth={0} overflow="hidden">
          {error ? (
            <text fg={theme.red} wrapMode="word" width={innerW}>
              {error}
            </text>
          ) : !service ? (
            <text fg={theme.dim}>This host offers no session archive.</text>
          ) : (
            lines.slice(first, first + bodyRows).map((line, offset) => {
              const index = first + offset
              const selected = index === cursor
              const actionable = Boolean(line.control || line.toggle || line.ref)
              return (
                <box
                  key={index}
                  id={`archive-line:${index}`}
                  height={1}
                  flexShrink={0}
                  backgroundColor={selected ? theme.surface3 : theme.surface}
                  onMouseDown={
                    actionable
                      ? (event) => {
                          const column = event.x - (event.currentTarget?.x ?? event.x)
                          if (event.button !== 0 || (line.actionColumns && (column < line.actionColumns.from || column >= line.actionColumns.to))) return
                          event.stopPropagation()
                          setCursor(index)
                          if (line.control || line.toggle || selected) activate(index)
                        }
                      : undefined
                  }
                >
                  <SpanText id={line.control ? `archive-panel-control:${line.control}` : undefined} wrapMode="none" selectable={!actionable}>
                    {line.spans.map((part, at) => (
                      <span key={at} fg={toneColor(theme, accent, part.tone)}>
                        {part.text}
                      </span>
                    ))}
                  </SpanText>
                </box>
              )
            })
          )}
        </box>
        {maxTop > 0 ? (
          <ListScrollbar id="archive-scrollbar" total={lines.length} rows={bodyRows} start={first} theme={theme} onJump={scrollTo} draggable />
        ) : (
          <box width={1} flexShrink={0} />
        )}
      </box>
      <box paddingX={1} height={1} backgroundColor={theme.surface2}>
        <KeyHints hint={navigationHints} theme={theme} fg={theme.dim} width={innerW} />
      </box>
      <box paddingX={1} height={1} backgroundColor={theme.surface2}>
        <KeyHints hint={hints} theme={theme} fg={theme.dim} width={innerW} />
      </box>
      {picker && picked ? (
        <box
          position="absolute"
          top={0}
          left={0}
          width={popW - popoverFrameCells(docked)}
          height={popH - popoverFrameCells(docked)}
          zIndex={12}
          onMouseDown={primaryClick(() => setPicker(null))}
          onMouseScroll={(event) => event.stopPropagation()}
        >
          <box
            id="archive-picker"
            position="absolute"
            top={Math.max(1, Math.floor((popH - Math.min(pickerRows, picked.options.length) - 3) / 2))}
            left={Math.max(0, Math.floor((innerW - 54) / 2))}
            width={Math.min(innerW, 54)}
            border
            borderColor={theme.border2}
            title={` ${picked.label} `}
            backgroundColor={theme.surface}
            flexDirection="column"
            onMouseDown={(event) => event.stopPropagation()}
            {...wheelKeys(dispatch, (direction) => movePick(picker.index + direction * 3))}
          >
            <box flexDirection="row">
              <box flexGrow={1} minWidth={0} flexDirection="column">
                {picked.options.slice(picker.top, picker.top + pickerRows).map((option, offset) => (
                  <text
                    key={option.id}
                    id={`archive-option:${option.id}`}
                    paddingX={1}
                    height={1}
                    wrapMode="none"
                    selectable={false}
                    fg={option.id === picked.value ? theme.cyan : theme.text}
                    bg={picker.index === picker.top + offset ? theme.surface3 : undefined}
                    onMouseDown={primaryClick(() => choose(picked.id, option.id))}
                  >
                    {`${option.id === picked.value ? '●' : ' '} ${option.label}`}
                  </text>
                ))}
              </box>
              <ListScrollbar
                id="archive-picker-scrollbar"
                total={picked.options.length}
                rows={pickerRows}
                start={picker.top}
                theme={theme}
                onJump={(next) => setPicker({ ...picker, top: next, index: Math.min(Math.max(picker.index, next), next + pickerRows - 1) })}
                draggable
              />
            </box>
            <box height={1} paddingX={1} backgroundColor={theme.surface2}>
              <KeyHints hint="↑/↓ select · ⏎ apply · esc cancel" theme={theme} width={Math.min(innerW, 54) - 4} />
            </box>
          </box>
        </box>
      ) : null}
      {help ? (
        <ShortcutHelp
          title="Analytics shortcuts"
          groups={SHORTCUTS}
          theme={theme}
          width={popW - popoverFrameCells(docked)}
          height={popH - popoverFrameCells(docked)}
          scrollRef={helpScroll}
          onClose={() => setHelp(false)}
        />
      ) : null}
    </box>
  )
}
