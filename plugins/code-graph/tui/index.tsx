/** @jsxImportSource @opentui/react */
// TUI entry for the Code Graph: Status, Hot spots (most depended-on symbols, with how much an agent wrote) and Search.
// ⏎ opens a symbol's report; `c` callers, `l` callees, `i` impact, `n` the symbol itself, `o` opens its file.
import { SpanText } from '../../../tui/opentui/shell/sdk'
import { useEffect, useRef, useState } from 'react'
import type { TextareaRenderable } from '@opentui/core'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import {
  ClickableTabs,
  fitText,
  KeyHints,
  MODAL_CONTENT_Z_INDEX,
  popoverFrameCells,
  popoverRootProps,
  type TuiPluginView,
  type TuiPluginViewProps,
  useKeyDispatch,
  wheelKeys,
} from '../../../tui/opentui/shell/sdk'
import type { CodeGraphStatus } from '../../../lib/codeGraph/types'
import type { CodeGraphHotSpot, CodeGraphOverview, CodeGraphSymbolRow } from '../../../lib/plugins/codeGraph'
import { useCodeGraphView, type GraphReportTool } from '../useCodeGraphView'

type Tab = 'status' | 'hot' | 'search'
const KINDS = ['', 'function', 'class', 'method', 'interface', 'type_alias']
const short = (path: string, width: number) => (path.length <= width ? path : `…${path.slice(path.length - width + 1)}`)
type Row = CodeGraphSymbolRow | CodeGraphHotSpot
const REPORT_TABS: Array<{ id: GraphReportTool; label: string }> = [
  { id: 'node', label: 'Source' },
  { id: 'callers', label: 'Callers' },
  { id: 'callees', label: 'Callees' },
  { id: 'impact', label: 'Impact' },
]

/** A one-column scrollbar: the thumb is the visible share of the list and sits where the window is. */
function Track({ total, visible, offset, rows, thumb, rail }: { total: number; visible: number; offset: number; rows: number; thumb: string; rail: string }) {
  const scrolls = total > visible
  const size = scrolls ? Math.max(1, Math.round((rows * visible) / total)) : 0
  const at = scrolls ? Math.round(((rows - size) * offset) / Math.max(total - visible, 1)) : 0
  return (
    <box flexDirection="column" width={2} flexShrink={0} paddingLeft={1}>
      {Array.from({ length: rows }, (_, row) => (
        <text key={row} wrapMode="none" selectable={false} fg={row >= at && row < at + size ? thumb : rail}>
          {scrolls ? (row >= at && row < at + size ? '█' : '│') : ' '}
        </text>
      ))}
    </box>
  )
}
const TABS: Array<{ id: Tab; label: string; key: string }> = [
  { id: 'status', label: 'Overview', key: '1' },
  { id: 'hot', label: 'Hot spots', key: '2' },
  { id: 'search', label: 'Search', key: '3' },
]

type Tone = 'text' | 'muted' | 'dim' | 'cyan' | 'amber'
const BAR_WIDTH = 14
const bar = (value: number, max: number) => '█'.repeat(max > 0 ? Math.max(value > 0 ? 1 : 0, Math.round((value / max) * BAR_WIDTH)) : 0).padEnd(BAR_WIDTH, '░')
const compact = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

/** The Overview's summary: how much of the code is understood, where it lives, and what could not be read. */
function overviewLines(status: CodeGraphStatus | null, overview: CodeGraphOverview | null): Array<{ text: string; tone: Tone }> {
  if (!status) return []
  const lines: Array<{ text: string; tone: Tone }> = []
  const linked = status.edges ? Math.round(((status.edges - status.heuristicEdges) / status.edges) * 100) : 100
  lines.push({
    tone: 'text',
    text: `Trust  ${linked}% of links resolved by scope · ${100 - linked}% by name only (~) · ${overview ? Math.round(overview.parsedShare * 100) : 100}% of files parsed${status.indexedAt ? ` · indexed ${new Date(status.indexedAt).toLocaleTimeString()}` : ''}`,
  })
  if (overview) {
    const most = Math.max(...overview.languages.map((entry) => entry.symbols), 1)
    lines.push({ tone: 'cyan', text: 'Languages' })
    for (const entry of overview.languages.slice(0, 4))
      lines.push({
        tone: 'text',
        text: `  ${entry.language.padEnd(12)} ${bar(entry.symbols, most)} ${compact(entry.symbols).padStart(6)} symbols · ${compact(entry.files)} files`,
      })
    if (overview.subsystems.length) {
      const biggest = Math.max(...overview.subsystems.map((entry) => entry.files), 1)
      lines.push({ tone: 'cyan', text: 'Subsystems — files that call each other far more than anything else' })
      for (const entry of overview.subsystems.slice(0, 5))
        lines.push({
          tone: 'text',
          text: `  ${fitText(entry.label, 38).padEnd(38)} ${bar(entry.files, biggest)} ${String(entry.files).padStart(4)} files · ${Math.round(entry.cohesion * 100)}% inward · ${entry.core.slice(0, 2).join(', ')}`,
        })
    } else {
      const biggest = Math.max(...overview.areas.map((entry) => entry.symbols), 1)
      lines.push({ tone: 'cyan', text: 'Biggest areas' })
      for (const entry of overview.areas.slice(0, 5))
        lines.push({
          tone: 'text',
          text: `  ${fitText(entry.path, 32).padEnd(32)} ${bar(entry.symbols, biggest)} ${compact(entry.symbols).padStart(6)} symbols · ${compact(entry.files)} files`,
        })
    }
  }
  if (status.unindexedTotal)
    lines.push({
      tone: 'amber',
      text: `⚠ ${status.unindexedTotal} files not cleanly indexed — callers inside them are unknown, not absent: ${status.unindexed
        .slice(0, 2)
        .map((file) => file.path.split('/').pop())
        .join(', ')}${status.unindexedTotal > 2 ? ', …' : ''}`,
    })
  lines.push({ tone: 'cyan', text: 'Most depended-on symbols (⏎ source · c callers · i what a change reaches) — agent = share written by an agent' })
  return lines
}

function CodeGraph({ services, theme, accent, width, height, placement, registerKeys, setCapture, focused, close }: TuiPluginViewProps) {
  const wheel = wheelKeys(useKeyDispatch())
  const cwd = services.repository!.cwd
  const state = useCodeGraphView(services['code-graph']!, cwd)
  const openFile = services['open-file']
  const [tab, setTab] = useState<Tab>('status')
  const [cursor, setCursor] = useState(0)
  const [scroll, setScroll] = useState(0)
  const [typing, setTyping] = useState(false),
    [query, setQuery] = useState('')
  const input = useRef<TextareaRenderable>(null)

  const rows = tab === 'search' ? state.results : (state.hotSpots ?? [])
  const selected = rows[Math.min(cursor, rows.length - 1)]
  useEffect(() => {
    setCursor(0)
  }, [tab, state.results, state.includeTests])
  useEffect(() => {
    setScroll(0)
  }, [state.report?.symbol, state.report?.tool])
  useEffect(() => {
    setCapture(focused && typing ? 'input' : false)
    return () => setCapture(false)
  }, [typing, focused, setCapture])

  const open = (tool: GraphReportTool) => {
    if (selected) void state.open(selected.qname, tool)
  }
  const openSource = () => {
    if (selected && openFile) {
      if (placement === 'overlay') close()
      openFile.open(`${state.status?.root ?? cwd}/${selected.path}#L${selected.line}`)
    }
  }

  useEffect(() => {
    registerKeys((key) => {
      if (typing) {
        if (key.name === 'escape') {
          setTyping(false)
          return true
        }
        if (key.name === 'return') {
          setTyping(false)
          void state.search(input.current?.plainText ?? query)
          return true
        }
        return false
      }
      if (state.report) {
        const symbol = state.report.symbol
        if (key.name === 'escape' || key.sequence === 'q') {
          state.closeReport()
          return true
        }
        if (key.name === 'down' || key.sequence === 'j') {
          setScroll((value) => value + 1)
          return true
        }
        if (key.name === 'up' || key.sequence === 'k') {
          setScroll((value) => Math.max(value - 1, 0))
          return true
        }
        if (key.name === 'pagedown' || key.sequence === ' ') {
          setScroll((value) => value + 10)
          return true
        }
        if (key.name === 'pageup') {
          setScroll((value) => Math.max(value - 10, 0))
          return true
        }
        const jump: Record<string, GraphReportTool> = { n: 'node', c: 'callers', l: 'callees', i: 'impact' }
        if (jump[key.sequence ?? '']) {
          void state.open(symbol, jump[key.sequence!]!)
          return true
        }
        return true
      }
      if (key.name === 'escape' || key.sequence === 'q') {
        close()
        return true
      }
      const tabKey = TABS.find((entry) => entry.key === key.sequence)
      if (tabKey) {
        setTab(tabKey.id)
        return true
      }
      if (key.sequence === '/') {
        setTab('search')
        setTyping(true)
        return true
      }
      if (key.sequence === 't' && tab !== 'search') {
        state.setIncludeTests((value) => !value)
        return true
      }
      if (key.sequence === 'f' && tab === 'search') {
        const next = KINDS[(KINDS.indexOf(state.kind) + 1) % KINDS.length]!
        state.setKind(next)
        return true
      }
      if (key.sequence === 'r') {
        void state.sync(false)
        return true
      }
      if (key.sequence === 'R') {
        void state.sync(true)
        return true
      }
      if (key.name === 'down' || key.sequence === 'j') {
        setCursor((value) => Math.min(value + 1, Math.max(rows.length - 1, 0)))
        return true
      }
      if (key.name === 'up' || key.sequence === 'k') {
        setCursor((value) => Math.max(value - 1, 0))
        return true
      }
      if (key.name === 'return' || key.sequence === 'n') {
        open('node')
        return true
      }
      if (key.sequence === 'c') {
        open('callers')
        return true
      }
      if (key.sequence === 'l') {
        open('callees')
        return true
      }
      if (key.sequence === 'i') {
        open('impact')
        return true
      }
      if (key.sequence === 'o') {
        openSource()
        return true
      }
      return placement === 'overlay'
    })
    return () => registerKeys(null)
  })

  const docked = placement !== 'overlay'
  const frame = popoverFrameCells(docked)
  const popW = docked ? width : Math.min(width - 4, 130)
  const popH = docked ? height : Math.min(height - 2, 38)
  const innerW = popW - frame - 2
  // Tab strip, rule, body, rule, key hints.
  const bodyRows = Math.max(popH - frame - 4, 4)
  const listW = innerW - 2
  const summary = tab === 'status' ? overviewLines(state.status, state.overview).slice(0, Math.max(bodyRows - 6, 0)) : []
  const listCapacity = Math.max(bodyRows - summary.length - 4, 1)
  const listRows = Math.min(listCapacity, Math.max(rows.length, 1))
  const reportLines = state.report ? state.report.text.split('\n') : []
  const reportRows = bodyRows - 1
  const scrollTop = Math.min(scroll, Math.max(reportLines.length - reportRows, 0))
  const focus = rows[Math.min(cursor, rows.length - 1)] as Row | undefined
  const start = Math.max(0, Math.min(cursor - Math.floor(listRows / 2), rows.length - listRows))
  const status = state.status
  const stats = status
    ? `${status.files} files · ${status.symbols} symbols · ${status.edges - status.heuristicEdges} links by scope · ${status.heuristicEdges} by name${status.unindexedTotal ? ` · ${status.unindexedTotal} unparsed` : ''}`
    : ''
  const note = state.error ?? (state.busy ? `${state.busy}` : stats)
  const tabIndex = Math.max(
    TABS.findIndex((entry) => entry.id === tab),
    0,
  )
  const reportIndex = state.report
    ? Math.max(
        REPORT_TABS.findIndex((entry) => entry.id === state.report!.tool),
        0,
      )
    : 0
  const topUsers = Math.max(...(state.hotSpots ?? []).map((spot) => spot.dependents), 1)
  const hints = state.report
    ? 'j/k scroll · space page · n source · c callers · l callees · i impact · esc back'
    : `j/k move · ⏎ open · c callers · l callees · i impact · / search${tab === 'search' ? ' · f kind' : tab === 'hot' || tab === 'status' ? ` · t ${state.includeTests ? 'hide' : 'show'} tests` : ''}${openFile ? ' · o file' : ''} · r sync · R rebuild · esc close`

  return (
    <box
      id="code-graph"
      {...popoverRootProps(
        docked,
        { top: Math.max(Math.floor((height - popH) / 2), 0), left: Math.max(Math.floor((width - popW) / 2), 0), width: popW, height: popH },
        MODAL_CONTENT_Z_INDEX,
      )}
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border2 })}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={docked ? undefined : ' Code Graph '}
      titleColor={accent}
      paddingX={1}
    >
      <box flexDirection="row" height={1} flexShrink={0}>
        {state.report ? (
          <ClickableTabs
            tabs={REPORT_TABS}
            numbered={false}
            active={reportIndex}
            theme={theme}
            onSelect={(index) => void state.open(state.report!.symbol, REPORT_TABS[index]!.id)}
          />
        ) : (
          <ClickableTabs tabs={TABS} active={tabIndex} theme={theme} onSelect={(index) => setTab(TABS[index]!.id)} />
        )}
        <text fg={state.error ? theme.red : state.busy ? theme.amber : theme.dim} wrapMode="none">
          {fitText(state.report ? `${state.report.symbol}` : note, Math.max(innerW - (state.report ? 36 : 30), 10))}
        </text>
      </box>
      <text fg={theme.border} wrapMode="none" selectable={false}>
        {'─'.repeat(innerW)}
      </text>
      <box flexDirection="column" height={bodyRows} flexShrink={0} {...wheel}>
        {state.report ? (
          <>
            <text fg={theme.muted} wrapMode="none">
              {fitText(
                reportLines.length > reportRows
                  ? `lines ${scrollTop + 1}–${Math.min(scrollTop + reportRows, reportLines.length)} of ${reportLines.length}`
                  : `${reportLines.length} lines`,
                innerW,
              )}
            </text>
            <box flexDirection="row" height={reportRows}>
              <box flexDirection="column" width={listW}>
                {reportLines.slice(scrollTop, scrollTop + reportRows).map((line, index) => {
                  const numbered = /^(\s*\d+)(\s{1,3})(.*)$/.exec(line)
                  const heading =
                    /^(Product code|Tests|Callers of|Callees of|members|Reaches|Changing|\d+ hops|used by)/.test(line) ||
                    /^[A-Za-z_$][\w$.]* \[\w+\]$/.test(line)
                  return (
                    <SpanText
                      key={index}
                      wrapMode="none"
                      fg={line.startsWith('~') || /^\s+~/.test(line) ? theme.amber : heading ? theme.cyan : theme.text}
                      attributes={heading ? 1 : 0}
                    >
                      {numbered ? (
                        <>
                          <span fg={theme.dim}>
                            {numbered[1]}
                            {numbered[2]}
                          </span>
                          {fitText(numbered[3]!, listW - numbered[1]!.length - numbered[2]!.length)}
                        </>
                      ) : (
                        fitText(line, listW)
                      )}
                    </SpanText>
                  )
                })}
              </box>
              <Track total={reportLines.length} visible={reportRows} offset={scrollTop} rows={reportRows} thumb={theme.cyan} rail={theme.border} />
            </box>
          </>
        ) : typing ? (
          <box height={3} flexShrink={0}>
            <textarea ref={input} initialValue={query} focused={focused} width="100%" onContentChange={() => setQuery(input.current?.plainText ?? '')} />
          </box>
        ) : rows.length === 0 && tab !== 'status' ? (
          <text fg={theme.dim}>
            {tab === 'search'
              ? `Press / and type a name or a few words (${state.kind ? `kind: ${state.kind}` : 'any kind'}; f changes it). Product code is listed before tests.`
              : state.hotSpots
                ? 'No links indexed yet.'
                : (state.busy ?? '')}
          </text>
        ) : (
          <>
            {summary.map((line, index) => (
              <text key={`s${index}`} fg={theme[line.tone]} wrapMode="none" attributes={line.tone === 'cyan' ? 1 : 0}>
                {fitText(line.text, innerW)}
              </text>
            ))}
            {rows.length ? (
              <>
                <text fg={theme.muted} wrapMode="none" selectable={false}>
                  {fitText(
                    ` ${tab === 'search' ? `${rows.length} matches${state.kind ? ` · ${state.kind}` : ''}` : tab === 'hot' || tab === 'status' ? `symbol${' '.repeat(Math.max(listW - 6 - 22 - 1, 1))}${'used by'.padStart(10)}${'files'.padStart(6)}${'agent'.padStart(6)}` : ''}`,
                    innerW,
                  )}
                </text>
                <box flexDirection="row" height={listRows}>
                  <box flexDirection="column" width={listW}>
                    {rows.slice(start, start + listRows).map((row, offset) => {
                      const index = start + offset,
                        active = index === cursor
                      const spot = tab !== 'search' ? (row as CodeGraphHotSpot) : null
                      const barCells = spot ? Math.max(1, Math.round((spot.dependents / topUsers) * 5)) : 0
                      const agent = spot ? (spot.agentShare ? `${Math.round(spot.agentShare * 100)}%` : spot.agentShare === null ? '?' : '–') : ''
                      const tailW = spot ? 22 : 0
                      const room = listW - tailW - 2
                      const name = fitText(row.qname, Math.min(Math.max(Math.floor(room * 0.5), 18), room)),
                        kind = `${row.kind} `
                      const whereW = Math.max(room - name.length - kind.length - 2, 0)
                      const where = fitText(short(`${row.path}:${row.line}`, whereW), whereW)
                      return (
                        <box
                          key={row.id}
                          backgroundColor={active ? theme.surface3 : theme.surface}
                          onMouseDown={() => {
                            if (active) open('node')
                            else setCursor(index)
                          }}
                        >
                          <SpanText wrapMode="none" selectable={false}>
                            <span fg={accent}>{active ? '▌' : ' '}</span>
                            <span fg={active ? theme.text : theme.text} attributes={active ? 1 : 0}>
                              {name}
                            </span>
                            <span fg={theme.muted}>{` ${kind}`}</span>
                            <span fg={theme.dim}>{where}</span>
                            <span>{' '.repeat(Math.max(room - name.length - kind.length - 1 - where.length, 0))}</span>
                            {spot ? (
                              <>
                                <span fg={theme.cyan}>{'▰'.repeat(barCells)}</span>
                                <span fg={theme.border}>{'▱'.repeat(5 - barCells)}</span>
                                <span fg={theme.text}>{String(spot.dependents).padStart(5)}</span>
                                <span fg={theme.muted}>{String(spot.files).padStart(6)}</span>
                                <span fg={spot.agentShare ? theme.amber : theme.dim}>{agent.padStart(6)}</span>
                              </>
                            ) : null}
                          </SpanText>
                        </box>
                      )
                    })}
                  </box>
                  <Track total={rows.length} visible={listRows} offset={start} rows={listRows} thumb={theme.cyan} rail={theme.border} />
                </box>
                {focus ? (
                  <>
                    <text fg={theme.cyan} wrapMode="none">
                      {fitText(`${focus.qname}  ${focus.path}:${focus.line}`, innerW)}
                    </text>
                    <text fg={theme.muted} wrapMode="none">
                      {fitText(
                        'files' in focus
                          ? `used by ${focus.dependents} symbols in ${focus.files} files${focus.agentShare ? ` · ${Math.round(focus.agentShare * 100)}% agent-written${focus.model ? ` (${focus.model})` : ''}` : focus.agentShare === 0 ? ' · human-written or unattributed' : ''}${focus.sessionTitle ? ` · ${focus.sessionTitle}` : ''}`
                          : focus.signature,
                        innerW,
                      )}
                    </text>
                  </>
                ) : null}
              </>
            ) : (
              <text fg={theme.dim}>{state.busy ?? 'No links indexed yet.'}</text>
            )}
          </>
        )}
      </box>
      <text fg={theme.border} wrapMode="none" selectable={false}>
        {'─'.repeat(innerW)}
      </text>
      <KeyHints hint={hints} theme={theme} fg={theme.dim} width={innerW} />
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'code-graph', views: { 'code-graph': CodeGraph } }
