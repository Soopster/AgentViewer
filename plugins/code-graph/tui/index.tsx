/** @jsxImportSource @opentui/react */
// TUI entry for the Code Graph: Status, Hot spots (most depended-on symbols, with how much an agent wrote) and Search.
// ⏎ opens a symbol's report; `c` callers, `l` callees, `i` impact, `n` the symbol itself, `o` opens its file.
import { useEffect, useRef, useState } from 'react'
import type { TextareaRenderable } from '@opentui/core'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import { fitText, KeyHints, MODAL_CONTENT_Z_INDEX, popoverFrameCells, popoverRootProps, type TuiPluginView, type TuiPluginViewProps, useKeyDispatch, wheelKeys } from '../../../tui/opentui/shell/sdk'
import type { CodeGraphHotSpot } from '../../../lib/plugins/codeGraph'
import { useCodeGraphView, type GraphReportTool } from '../useCodeGraphView'

type Tab = 'status' | 'hot' | 'search'
const TABS: Array<{ id: Tab; label: string; key: string }> = [{ id: 'status', label: 'Status', key: '1' }, { id: 'hot', label: 'Hot spots', key: '2' }, { id: 'search', label: 'Search', key: '3' }]

function CodeGraph({ services, theme, accent, width, height, placement, registerKeys, setCapture, focused, close }: TuiPluginViewProps) {
  const wheel = wheelKeys(useKeyDispatch())
  const cwd = services.repository!.cwd
  const state = useCodeGraphView(services['code-graph']!, cwd)
  const openFile = services['open-file']
  const [tab, setTab] = useState<Tab>('status')
  const [cursor, setCursor] = useState(0)
  const [typing, setTyping] = useState(false), [query, setQuery] = useState('')
  const input = useRef<TextareaRenderable>(null)

  const rows = tab === 'hot' ? state.hotSpots ?? [] : tab === 'search' ? state.results : []
  const selected = rows[Math.min(cursor, rows.length - 1)]
  useEffect(() => { setCursor(0) }, [tab, state.results])
  useEffect(() => { setCapture(focused && typing ? 'input' : false); return () => setCapture(false) }, [typing, focused, setCapture])

  const open = (tool: GraphReportTool) => { if (selected) void state.open(selected.qname, tool) }
  const openSource = () => { if (selected && openFile) { if (placement === 'overlay') close(); openFile.open(`${state.status?.root ?? cwd}/${selected.path}#L${selected.line}`) } }

  useEffect(() => {
    registerKeys(key => {
      if (typing) {
        if (key.name === 'escape') { setTyping(false); return true }
        if (key.name === 'return') { setTyping(false); void state.search(input.current?.plainText ?? query); return true }
        return false
      }
      if (state.report) { if (key.name === 'escape' || key.sequence === 'q') { state.closeReport(); return true }; return true }
      if (key.name === 'escape' || key.sequence === 'q') { close(); return true }
      const tabKey = TABS.find(entry => entry.key === key.sequence); if (tabKey) { setTab(tabKey.id); return true }
      if (key.sequence === '/') { setTab('search'); setTyping(true); return true }
      if (key.sequence === 'r') { void state.sync(false); return true }
      if (key.sequence === 'R') { void state.sync(true); return true }
      if (key.name === 'down' || key.sequence === 'j') { setCursor(value => Math.min(value + 1, Math.max(rows.length - 1, 0))); return true }
      if (key.name === 'up' || key.sequence === 'k') { setCursor(value => Math.max(value - 1, 0)); return true }
      if (key.name === 'return' || key.sequence === 'n') { open('node'); return true }
      if (key.sequence === 'c') { open('callers'); return true }
      if (key.sequence === 'l') { open('callees'); return true }
      if (key.sequence === 'i') { open('impact'); return true }
      if (key.sequence === 'o') { openSource(); return true }
      return placement === 'overlay'
    })
    return () => registerKeys(null)
  })

  const docked = placement !== 'overlay'
  const frame = popoverFrameCells(docked)
  const popW = docked ? width : Math.min(width - 4, 130)
  const popH = docked ? height : Math.min(height - 2, 38)
  const innerW = popW - frame - 2
  const bodyRows = Math.max(popH - frame - 5, 3)
  const start = Math.max(0, Math.min(cursor - Math.floor(bodyRows / 2), rows.length - bodyRows))
  const status = state.status
  const header = status ? `${status.files} files · ${status.symbols} symbols · ${status.edges} links (${status.heuristicEdges} by name only)${status.unindexedTotal ? ` · ${status.unindexedTotal} not indexed` : ''}` : state.busy ?? 'Code Graph'
  const hints = state.report ? 'esc back' : `${TABS.map(entry => `${entry.key} ${entry.label.toLowerCase()}`).join(' · ')} · / search · j/k move · ⏎ symbol · c callers · l callees · i impact${openFile ? ' · o open' : ''} · r sync · R rebuild · esc close`
  const share = (value: number | null) => (value === null ? '   ?' : `${Math.round(value * 100)}%`.padStart(4))

  return (
    <box id="code-graph" {...popoverRootProps(docked, { top: Math.max(Math.floor((height - popH) / 2), 0), left: Math.max(Math.floor((width - popW) / 2), 0), width: popW, height: popH }, MODAL_CONTENT_Z_INDEX)}
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border2 })}
      backgroundColor={theme.surface} flexDirection="column" title={docked ? undefined : ' Code Graph '} titleColor={accent}>
      <box paddingX={1} backgroundColor={theme.surface2} flexDirection="column">
        <text fg={accent} wrapMode="none">{fitText(header, innerW)}</text>
        <text fg={state.error ? theme.red : theme.muted} wrapMode="none">{fitText(state.error ?? (state.busy && status ? state.busy : TABS.map(entry => `${entry.id === tab ? '▸' : ' '}${entry.label}`).join('   ')), innerW)}</text>
      </box>
      <box paddingX={1} flexDirection="column" height={bodyRows + 1} {...wheel}>
        {state.report ? <box flexDirection="column"><text fg={accent} wrapMode="none">{fitText(`${state.report.tool} · ${state.report.symbol}`, innerW)}</text>
          {state.report.text.split('\n').slice(0, bodyRows).map((line, index) => <text key={index} fg={line.startsWith('~') ? theme.amber : theme.text} wrapMode="none">{fitText(line, innerW)}</text>)}</box>
          : tab === 'status' ? <box flexDirection="column">
            {status ? <>
              <text fg={theme.text} wrapMode="none">{fitText(`Languages: ${Object.entries(status.languages).map(([name, count]) => `${name} ${count}`).join(', ') || 'none'}`, innerW)}</text>
              <text fg={theme.muted} wrapMode="none">{fitText(status.indexedAt ? `Indexed ${new Date(status.indexedAt).toLocaleString()}` : 'Not indexed yet — press r', innerW)}</text>
              <text fg={theme.text} wrapMode="none">{fitText(`Links: ${status.edges - status.heuristicEdges} by scope · ${status.heuristicEdges} by name only (${status.edges ? Math.round(status.heuristicEdges / status.edges * 100) : 0}%) — name-only links are marked ~ and left out of hot spots`, innerW)}</text>
              <text fg={theme.dim} wrapMode="none">{fitText(`Next: 2 hot spots (most depended-on symbols and who wrote them) · / search for a symbol, ⏎ opens it`, innerW)}</text>
              {status.unindexedTotal ? <text fg={theme.text} wrapMode="none">{fitText(`${status.unindexedTotal} files not cleanly indexed:`, innerW)}</text> : null}
              {status.unindexed.slice(0, Math.max(bodyRows - 7, 1)).map(file => <text key={file.path} fg={theme.amber} wrapMode="none">{fitText(`  ${file.status === 'syntax-errors' ? 'syntax errors' : file.status} · ${file.path}${file.status === 'syntax-errors' || !file.reason ? '' : ` — ${file.reason}`}`, innerW)}</text>)}
              {status.unindexedTotal ? <text fg={theme.dim} wrapMode="none">{fitText(`${status.unindexedTotal > status.unindexed.length ? `+${status.unindexedTotal - status.unindexed.length} more · ` : ''}Callers inside these files are unknown, not absent.`, innerW)}</text> : null}
            </> : <text fg={theme.dim}>{state.busy ?? ''}</text>}
          </box>
          : typing ? <box height={3} flexShrink={0}><textarea ref={input} initialValue={query} focused={focused} width="100%" onContentChange={() => setQuery(input.current?.plainText ?? '')} /></box>
          : rows.length === 0 ? <text fg={theme.dim}>{tab === 'search' ? 'Press / and type a name.' : state.hotSpots ? 'No links indexed yet.' : state.busy ?? ''}</text>
          : <>
            <text fg={theme.dim} wrapMode="none" selectable={false}>{fitText(tab === 'hot' ? ' symbol'.padEnd(innerW - 40) + 'users agent model' : ' symbol'.padEnd(innerW - 28) + 'where', innerW)}</text>
            {rows.slice(start, start + bodyRows).map((row, offset) => {
              const index = start + offset, active = index === cursor
              const spot = tab === 'hot' ? row as CodeGraphHotSpot : null
              const tail = spot ? `${String(spot.dependents).padStart(5)} ${share(spot.agentShare)} ${fitText(spot.model ?? '', 20).padEnd(20)}` : fitText(`${row.path}:${row.line}`, 26).padStart(26)
              return <box key={row.id} backgroundColor={active ? theme.surface3 : theme.surface} onMouseDown={() => { if (active) open('node'); else setCursor(index) }}>
                <text wrapMode="none" selectable={false}><span fg={theme.cyan}>{active ? '▎' : ' '}</span><span fg={theme.text}>{fitText(`${row.qname} [${row.kind}]`, innerW - tail.length - 2).padEnd(innerW - tail.length - 2)}</span><span fg={theme.muted}>{` ${tail}`}</span></text>
              </box>
            })}
          </>}
      </box>
      <box paddingX={1} backgroundColor={theme.surface2}><KeyHints hint={hints} theme={theme} fg={theme.dim} width={innerW} /></box>
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'code-graph', views: { 'code-graph': CodeGraph } }
