/** @jsxImportSource @opentui/react */
// The terminal view of an archive report, shared by the plugins that read one:
// report tabs, a time range, project scope, and rows that open their session.
import { useEffect, useMemo, useRef, useState } from 'react'
import { scanLabel, reportCsv, reportMarkdown } from '../../../lib/archive/format'
import { reportLines, type LineTone } from '../../../lib/archive/lines'
import { ARCHIVE_RANGES, RANGE_DAYS, RANGE_LABELS, type ArchiveControl, type ArchiveDocument, type ArchiveRange, type ArchiveRef, type ArchiveReportId, type ArchiveRequest } from '../../../lib/archive/types'
import type { TuiThemePalette } from '../../theme'
import { popoverFrameCells, popoverRootProps } from '../dockedPopover'
import { MODAL_CONTENT_Z_INDEX } from '../layers'
import { ClickableTabs, KeyHints, useKeyDispatch, wheelKeys } from '../mouseKeys'
import { fitText } from '../textLayout'
import type { TuiPluginViewProps } from './pluginTypes'

const SCAN_POLL_MS = 1_500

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

export function ArchiveReportView({ report, services, theme, accent, width, height, placement, registerKeys, close, useState: useScoped, header }: TuiPluginViewProps & { report: ArchiveReportId; header?: React.ReactNode }) {
  const wheel = wheelKeys(useKeyDispatch())
  const service = services.archive
  const cwd = services.repository?.cwd ?? services.session?.session?.cwd ?? null
  const [view, setView] = useScoped<string>('view', '')
  const [range, setRange] = useScoped<ArchiveRange>('range', '30d')
  const [scoped, setScoped] = useScoped<boolean>('scoped', false)
  const [choices, setChoices] = useScoped<Record<string, string>>('choices', NO_CHOICES)
  const [opened, setOpened] = useScoped<string[]>('opened', NONE_OPENED)
  const [custom, setCustom] = useScoped<{ from: string; to: string } | null>('window', null)
  const [asking, setAsking] = useState<'confirm' | 'running' | null>(null)
  const session = services.session?.session ?? null
  const sessionRef = report === 'session' && session?.provider ? { provider: session.provider, sessionId: session.sessionId } : null
  const [document, setDocument] = useState<ArchiveDocument | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [cursor, setCursor] = useState(-1)
  const [top, setTop] = useState(0)
  const serviceRef = useRef(service)
  serviceRef.current = service
  // `provider` and `model` filter the records; every other choice belongs to the report.
  const request: ArchiveRequest = {
    report, view: view || undefined, range, cwd: scoped ? cwd : null, session: sessionRef, from: custom?.from, to: custom?.to,
    provider: (choices.provider || null) as ArchiveRequest['provider'], model: choices.model || null, options: choices,
  }

  useEffect(() => {
    if (!serviceRef.current) return undefined
    const controller = new AbortController()
    serviceRef.current.read(request, controller.signal)
      .then((next) => { if (!controller.signal.aborted) { setDocument(next); setError(null) } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)) })
    return () => controller.abort()
  }, [report, view, range, scoped, cwd, choices, custom, sessionRef?.sessionId, tick])

  // While a scan is running the report grows; read it again until it settles.
  useEffect(() => {
    if (!document?.scan.running) return undefined
    const timer = setTimeout(() => setTick((value) => value + 1), SCAN_POLL_MS)
    return () => clearTimeout(timer)
  }, [document])

  useEffect(() => { setCursor(-1); setTop(0) }, [view, range, scoped, custom])

  const docked = placement !== 'overlay'
  const popW = docked ? width : Math.min(width - 4, 140)
  const popH = docked ? height : Math.min(height - 2, 48)
  const innerW = Math.max(popW - popoverFrameCells(docked) - 2, 20)
  const bodyRows = Math.max(popH - popoverFrameCells(docked) - 5 - (header ? 1 : 0), 3)
  const lines = useMemo(() => document ? reportLines(document, innerW, new Set(opened)) : [], [document, innerW, opened])
  const selectable = useMemo(() => lines.flatMap((line, index) => line.ref || line.control || line.toggle ? [index] : []), [lines])
  const maxTop = Math.max(lines.length - bodyRows, 0)
  const first = Math.min(top, maxTop)

  // With rows to open, the cursor moves between them and the view follows;
  // otherwise the same keys scroll.
  const move = (step: number) => {
    if (!selectable.length) { setTop((value) => Math.max(0, Math.min(value + step, maxTop))); return }
    const at = selectable.indexOf(cursor)
    const next = at < 0 ? (step > 0 ? selectable.find((index) => index >= first) ?? selectable[0] : selectable.at(-1)!)
      : selectable[Math.max(0, Math.min(at + step, selectable.length - 1))]
    // Past the last row, keep scrolling to whatever follows the table.
    if (at >= 0 && next === cursor) { setTop(Math.max(0, Math.min(first + step, maxTop))); return }
    setCursor(next)
    if (next < first) setTop(next)
    else if (next >= first + bodyRows) setTop(Math.min(next - bodyRows + 1, maxTop))
  }

  const open = (ref: ArchiveRef | undefined) => {
    const navigation = services['session-navigation']
    if (!ref || !navigation) return
    if (placement === 'overlay') close()
    navigation.open({ provider: ref.provider, sessionId: ref.sessionId, providerInstanceId: ref.providerInstanceId }, ref.messageUuid)
  }

  const views = document?.views ?? []
  const viewIndex = Math.max(views.findIndex((entry) => entry.id === document?.view), 0)
  const stepView = (step: number) => { if (views.length) setView(views[(viewIndex + step + views.length) % views.length].id) }

  const controls = document?.controls ?? []
  // Panel controls are rows of their panel; the toolbar keeps the report-wide ones.
  const inPanels = new Set(document?.blocks.flatMap((block) => block.controls ?? []) ?? [])
  const toolbar = controls.filter((control) => !inPanels.has(control.id))
  const CONTROL_KEYS: Record<string, string> = { metric: 't', group: 'g', project: 'P', provider: 'p', model: 'm', automation: 'i', measure: 'v' }
  const step = (control: ArchiveControl, by = 1) => {
    const at = control.options.findIndex((option) => option.id === control.value)
    setChoices((previous) => ({ ...previous, [control.id]: control.options[(at + by + control.options.length) % control.options.length].id }))
  }
  const activate = (index: number) => {
    const line = lines[index]
    const control = controls.find((entry) => entry.id === line?.control)
    if (control) step(control)
    else if (line?.toggle) setOpened((previous) => previous.includes(line.toggle!) ? previous.filter((id) => id !== line.toggle) : [...previous, line.toggle!])
    else open(line?.ref)
  }
  const nextRange = () => { setCustom(null); setRange((value) => ARCHIVE_RANGES[(ARCHIVE_RANGES.indexOf(value) + 1) % ARCHIVE_RANGES.length]) }
  // `[` and `]` move the window back and forward by its own length.
  const shift = (by: number) => {
    if (range === 'all') return
    const length = RANGE_DAYS[range]
    const end = new Date(`${custom?.to ?? new Date().toLocaleDateString('sv-SE')}T12:00:00`)
    end.setDate(end.getDate() + by * length)
    if (end.toLocaleDateString('sv-SE') >= new Date().toLocaleDateString('sv-SE')) { setCustom(null); return }
    const start = new Date(end)
    start.setDate(start.getDate() - (length - 1))
    setCustom({ from: start.toLocaleDateString('sv-SE'), to: end.toLocaleDateString('sv-SE') })
  }
  const insights = report === 'quality' && document?.view === 'insights'
  const generate = () => {
    if (asking !== 'confirm') { setAsking('confirm'); return }
    setAsking('running')
    void serviceRef.current?.insight(request).then(({ id }) => { setChoices((previous) => ({ ...previous, insight: id })); setTick((value) => value + 1) })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause))).finally(() => setAsking(null))
  }

  useEffect(() => {
    registerKeys((key) => {
      if (key.name === 'escape' || key.sequence === 'q') { close(); return true }
      if (key.name === 'down' || key.sequence === 'j') { move(1); return true }
      if (key.name === 'up' || key.sequence === 'k') { move(-1); return true }
      if (key.name === 'pagedown') { setCursor(-1); setTop(Math.min(first + bodyRows, maxTop)); return true }
      if (key.name === 'pageup') { setCursor(-1); setTop(Math.max(first - bodyRows, 0)); return true }
      if (key.name === 'right' || (key.name === 'tab' && !key.shift)) { stepView(1); return true }
      if (key.name === 'left' || (key.name === 'tab' && key.shift)) { stepView(-1); return true }
      if (/^[1-9]$/.test(key.sequence) && views[Number(key.sequence) - 1]) { setView(views[Number(key.sequence) - 1].id); return true }
      if (key.sequence === 'r') { nextRange(); return true }
      if (key.sequence === '[') { shift(-1); return true }
      if (key.sequence === ']') { shift(1); return true }
      if (key.sequence === 'G' && insights && asking !== 'running') { generate(); return true }
      if (asking === 'confirm') setAsking(null)
      if (key.sequence === 'o' && lines[cursor]?.ref) { open(lines[cursor].ref); return true }
      const control = toolbar.find((entry) => CONTROL_KEYS[entry.id] === key.sequence)
      if (control) { step(control); return true }
      if (key.sequence === 'a' && cwd) { setScoped((value) => !value); return true }
      if (key.sequence === 'R') { void serviceRef.current?.rescan().then(() => setTick((value) => value + 1)); return true }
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
      if (key.name === 'return' || key.name === 'space') { activate(cursor); return true }
      return placement === 'overlay'
    })
    return () => registerKeys(null)
  })

  const hints = [
    selectable.length ? 'j/k select · ⏎ open' : 'j/k scroll',
    ...(views.length > 1 ? ['←/→ view'] : []),
    ...(cwd && report !== 'session' ? [`a ${scoped ? 'all projects' : 'this project'}`] : []),
    ...(report !== 'session' && range !== 'all' ? ['[/] earlier·later'] : []),
    ...(insights ? [asking === 'confirm' ? 'G again to spend usage' : asking === 'running' ? 'asking the model…' : 'G generate'] : []),
    'R rescan',
    ...(services.clipboard ? ['y copy · Y csv'] : []),
    ...(services.composer?.appendPrompt ? ['c ask'] : []),
    'esc close',
  ].join(' · ')
  const title = document?.title ?? 'Reading sessions…'

  return (
    <box id={`archive-${report}`} {...popoverRootProps(docked, { top: Math.max(Math.floor((height - popH) / 2), 0), left: Math.max(Math.floor((width - popW) / 2), 0), width: popW, height: popH }, MODAL_CONTENT_Z_INDEX)}
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border2 })}
      backgroundColor={theme.surface} flexDirection="column" title={docked ? undefined : ` ${title} `} titleColor={accent}>
      {header}
      <box paddingX={1} height={1} backgroundColor={theme.surface2}>
        {views.length ? <ClickableTabs tabs={views.map((entry) => entry.label)} active={viewIndex} theme={theme} onSelect={(index) => setView(views[index].id)} width={innerW} activeFg={accent} inactiveFg={theme.muted} /> : <text fg={theme.dim}>{' '}</text>}
      </box>
      <box paddingX={1} height={1}>
        <text fg={theme.dim} wrapMode="none">{fitText(document ? `${document.subtitle} · ${scanLabel(document)}` : ' ', innerW)}</text>
      </box>
      <box paddingX={1} height={1} flexDirection="row">
        {report === 'session' ? null : <>
          <text fg={theme.dim} wrapMode="none">r </text>
          <text id="archive-control:range" fg={theme.text} wrapMode="none" selectable={false} onMouseDown={nextRange}>{`[${custom ? `${custom.from.slice(5)} – ${custom.to.slice(5)}` : RANGE_LABELS[range]} ▾]  `}</text>
        </>}
        {toolbar.map((control) => (
          <box key={control.id} flexDirection="row">
            <text fg={theme.dim} wrapMode="none">{CONTROL_KEYS[control.id] ? `${CONTROL_KEYS[control.id]} ` : ''}</text>
            <text id={`archive-control:${control.id}`} fg={theme.text} wrapMode="none" selectable={false} onMouseDown={() => step(control)}>
              {`[${control.label}: ${fitText(control.options.find((option) => option.id === control.value)?.label ?? 'All', 14)} ▾]  `}
            </text>
          </box>
        ))}
      </box>
      <box paddingX={1} flexDirection="column" height={bodyRows} {...wheel}>
        {error ? <text fg={theme.red} wrapMode="word" width={innerW}>{error}</text>
          : !service ? <text fg={theme.dim}>This host offers no session archive.</text>
          : lines.slice(first, first + bodyRows).map((line, offset) => {
            const index = first + offset
            const selected = index === cursor
            return (
              <box key={index} id={`archive-line:${index}`} height={1} backgroundColor={selected ? theme.surface3 : theme.surface}
                onMouseDown={line.control || line.toggle ? () => { setCursor(index); activate(index) } : line.ref ? () => { if (selected) open(line.ref); else setCursor(index) } : undefined}>
                <text wrapMode="none" selectable={!line.ref && !line.control && !line.toggle}>
                  {line.spans.map((part, at) => <span key={at} fg={toneColor(theme, accent, part.tone)}>{part.text}</span>)}
                </text>
              </box>
            )
          })}
      </box>
      <box paddingX={1} height={1} backgroundColor={theme.surface2}>
        <KeyHints hint={hints} theme={theme} fg={theme.dim} width={innerW} />
      </box>
    </box>
  )
}
