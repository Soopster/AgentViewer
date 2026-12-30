/** @jsxImportSource @opentui/react */
// TUI Beads: board, dependency graph, epic tree and timeline over one cursor.
import { SpanText } from '../../../tui/opentui/shell/sdk'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { BoxRenderable, ScrollBoxRenderable, TextareaRenderable } from '@opentui/core'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import {
  ClickableTabs,
  fitText,
  KeyHints,
  PopoverDetachButton,
  popoverRootProps,
  rowMouse,
  ShortcutHelp,
  useKeyDispatch,
  wheelKeys,
  keyFromLabel,
  type ShortcutHelpGroup,
  type TuiPluginView,
  type TuiPluginViewProps,
} from '../../../tui/opentui/shell/sdk'
import {
  beadDetail,
  beadTree,
  boardColumns,
  closers,
  graphLayout,
  lineage,
  progressBar,
  rollup,
  timeline,
  BOARD_COLUMNS,
  STATE_GLYPH,
  STATE_LABEL,
  type Bead,
} from '../../../lib/beads/model'
import { drawGraph } from '../../../lib/beads/graphText'
import { useBeadsView } from '../useBeadsView'
import { subscribeBeadSeed, takeBeadSeed, type BeadSeed } from '../seed'
import { cursorGrid, moveCursor, promptOperation, visibleIssues, PRIORITY_TONE, PROMPT_LABEL, STATE_TONE, TABS, type Prompt, type Tab } from '../viewModel'

const HELP: readonly ShortcutHelpGroup[] = [
  {
    title: 'Move',
    rows: [
      ['1 / 2 / 3 / 4', 'Board / graph / epics / timeline'],
      ['h j k l, arrows', 'Move between columns, layers and rows'],
      ['Enter', 'Show or hide details (fold an epic in Epics)'],
      ['PgUp / PgDn', 'Scroll details'],
      ['/', 'Search'],
      ['v', 'Only issues linked to this session'],
      ['z', 'Graph: focus the selected epic'],
    ],
  },
  {
    title: 'Work',
    rows: [
      ['n', 'New issue'],
      ['c / u', 'Claim / release'],
      ['x / o', 'Close with a note / reopen'],
      ['m', 'Comment'],
      ['b', 'Add a blocker'],
      ['p', 'Cycle priority'],
      ['f', 'Defer'],
      ['⇧D', 'Remove (press twice)'],
    ],
  },
  {
    title: 'Edit',
    rows: [
      ['e / E', 'Edit title / description (⌃J adds a line)'],
      ['B', 'Remove a blocker'],
      ['S', 'Squash a finished molecule into a summary'],
      ['F', "Save a molecule's steps as a formula"],
      ['X', 'Burn a molecule (press twice)'],
      ['C', 'Compact old closed issues (press twice)'],
    ],
  },
  {
    title: 'Agents',
    rows: [
      ['d', 'Dispatch: a new chat on this issue (press twice)'],
      ['t', 'Team: hand this epic to a Coordinator team (twice)'],
      ['s', 'Link the current session'],
      ['i', "Open the issue's session"],
      ['P', 'Pour a formula'],
      ['g', 'Check pull request gates'],
    ],
  },
]
const COLUMN_TITLE = { ready: 'Ready', blocked: 'Blocked', active: 'In progress', closed: 'Done' } as const

function Beads(props: TuiPluginViewProps) {
  const { services, theme, width, height, focused, placement, detach, registerKeys, setCapture, useState: scoped } = props
  const view = useBeadsView(services.beads!, services.repository!.cwd)
  const { issues, index, snapshot } = view
  const [tab, setTab] = scoped<Tab>('tab', 'Board')
  const [selectedId, setSelected] = scoped<string | null>('selected', null)
  const [query, setQuery] = scoped('query', '')
  const [mine, setMine] = scoped('mine', false)
  const [detail, setDetail] = scoped('detail', true)
  const [graphRoot, setGraphRoot] = scoped<string | null>('graphRoot', null)
  const [foldedList, setFolded] = scoped<string[]>('folded', [])
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  const [armed, setArmed] = useState<string | null>(null)
  const [help, setHelp] = useState(false)
  // Too narrow for a side pane, details cover the list, so only Enter opens them.
  const [reading, setReading] = useState(false)
  const [seed, setSeed] = useState<(BeadSeed & { at: number }) | null>(null)
  const seeds = useRef(0)
  useEffect(() => {
    const accept = (value: BeadSeed) => {
      setSeed({ ...value, at: ++seeds.current })
      setPrompt('new')
    }
    const waiting = takeBeadSeed()
    if (waiting) accept(waiting)
    return subscribeBeadSeed(accept)
  }, [])
  const input = useRef<TextareaRenderable>(null),
    body = useRef<ScrollBoxRenderable>(null),
    detailBox = useRef<ScrollBoxRenderable>(null)
  const helpScroll = useRef<ScrollBoxRenderable>(null),
    cursorRow = useRef<BoxRenderable>(null)
  const dispatch = useKeyDispatch()
  const session = services.session?.session
  const sessionRef = session?.provider ? { sessionId: session.sessionId, provider: session.provider } : null

  const overlay = placement === 'overlay'
  const w = overlay ? Math.max(1, width - 2) : width,
    h = overlay ? Math.max(1, height - 2) : height
  const inner = Math.max(1, w - (overlay ? 2 : 0))
  const folded = useMemo(() => new Set(foldedList), [foldedList])
  const shown = useMemo(
    () => new Set(visibleIssues(issues, query, session?.sessionId ?? null, mine).map((bead) => bead.id)),
    [issues, query, mine, session?.sessionId],
  )
  const root = graphRoot && index.byId.has(graphRoot) ? graphRoot : undefined
  const grid = useMemo(() => cursorGrid(tab, issues, index, folded, shown, root), [tab, issues, index, folded, shown, root])
  const selected: Bead | null =
    (selectedId && grid.some((ids) => ids.includes(selectedId)) ? index.byId.get(selectedId) : undefined) ??
    index.byId.get(grid.find((ids) => ids.length)?.[0] ?? '') ??
    null
  const graphing = tab === 'Graph'
  const map = useMemo(() => {
    if (!graphing) return null
    const layout = graphLayout(issues, index, { root })
    return {
      layout,
      drawn: drawGraph(
        layout,
        (id) => {
          const bead = index.byId.get(id)!
          return `${STATE_GLYPH[index.state.get(id)!]} ${id.replace(/^bd-/, '')} ${bead.title}`
        },
        { nodeWidth: 28 },
      ),
    }
  }, [graphing, issues, index, root])
  const sideDetail = detail && inner >= 100 && selected !== null
  const fullDetail = reading && inner < 100 && prompt === null && selected !== null
  const detailWidth = sideDetail ? Math.min(52, Math.floor(inner * 0.34)) : 0
  const mainWidth = inner - detailWidth
  const counts = useMemo(() => boardColumns(issues, index), [issues, index])

  useEffect(() => {
    setCapture(focused ? (prompt ? 'input' : help) : false)
    return () => setCapture(false)
  }, [prompt, help, focused, setCapture])
  useEffect(() => {
    if (cursorRow.current) body.current?.scrollChildIntoView(cursorRow.current.id)
  }, [selected?.id, tab])
  useEffect(() => {
    detailBox.current?.scrollTo(0)
  }, [selected?.id])
  // A prompt that opens with text is there to be edited: the cursor starts after it.
  useEffect(() => {
    if (prompt) input.current?.gotoBufferEnd()
  }, [prompt, selected?.id, seed?.at])
  useEffect(() => {
    setArmed(null)
  }, [selected?.id, tab])

  const confirm = (key: string, question: string, act: () => void) => {
    if (armed === key) {
      setArmed(null)
      act()
    } else {
      setArmed(key)
      view.setNotice({ text: question, failed: false })
    }
  }
  const submit = () => {
    const kind = prompt!,
      written = input.current?.plainText ?? ''
    const line = kind === 'description' ? written : written.replace(/\n/g, ' ')
    setPrompt(null)
    setSeed(null)
    if (kind === 'search') {
      setQuery(line.trim())
      return
    }
    if (kind === 'distill') {
      if (selected && line.trim()) void view.distill(selected.id, line.trim())
      return
    }
    try {
      let operation = promptOperation(kind, line, selected)
      if (operation?.type === 'create') {
        const link = seed?.session ?? (mine ? sessionRef : null)
        operation = {
          ...operation,
          issue: { ...operation.issue, ...(seed?.description ? { description: seed.description } : {}) },
          ...(link ? { session: { ...link, at: Date.now() } } : {}),
        }
      }
      if (operation)
        void view.apply(operation).then((value) => {
          if (value?.result.id) setSelected(value.result.id)
        })
    } catch (error) {
      view.setNotice({ text: error instanceof Error ? error.message : String(error), failed: true })
    }
  }
  const promptStart =
    prompt === 'search'
      ? query
      : prompt === 'new'
        ? (seed?.title ?? '')
        : prompt === 'title'
          ? (selected?.title ?? '')
          : prompt === 'description'
            ? (selected?.description ?? '')
            : prompt === 'undep'
              ? (selected?.deps[0]?.on ?? '')
              : ''
  const select = (id: string) => setSelected(id)

  useEffect(() => {
    registerKeys((key) => {
      if (!focused) return false
      if (help) {
        if (key.name === 'escape' || key.sequence === '?') setHelp(false)
        else if (key.name === 'j' || key.name === 'down') helpScroll.current?.scrollBy(1)
        else if (key.name === 'k' || key.name === 'up') helpScroll.current?.scrollBy(-1)
        return true
      }
      if (prompt) {
        if (key.name === 'escape') {
          setPrompt(null)
          setSeed(null)
          return true
        }
        if (key.name === 'return') {
          submit()
          return true
        }
        return false
      }
      if (key.ctrl || key.meta) return false
      const typed = key.shift && key.name.length === 1 ? key.name.toUpperCase() : key.sequence?.length === 1 ? key.sequence : key.name
      const move = (dx: number, dy: number) => {
        const next = moveCursor(grid, selected?.id ?? null, dx, dy)
        if (next) select(next)
      }
      const need = (act: (bead: Bead) => void) => {
        if (selected) act(selected)
      }
      const ask = (kind: Prompt) => {
        if (kind === 'new' || kind === 'pour' || kind === 'search' || selected) setPrompt(kind)
      }
      if (typed === '1' || typed === '2' || typed === '3' || typed === '4') {
        setReading(false)
        setTab(TABS[Number(typed) - 1]!)
        return true
      }
      // Shifted letters and named keys are read by name; everything else by the character typed.
      const named = ['escape', 'return', 'tab', 'pageup', 'pagedown', 'up', 'down', 'left', 'right']
      switch (named.includes(key.name) ? key.name : typed) {
        case 'e':
          ask('title')
          break
        case 'E':
          ask('description')
          break
        case 'B':
          ask('undep')
          break
        case 'S':
          ask('squash')
          break
        case 'F':
          ask('distill')
          break
        case 'X':
          need((bead) =>
            confirm(`burn:${bead.id}`, `Burn ${bead.id} and its steps without a summary? ⇧X again burns.`, () => {
              void view.apply({ type: 'burn', id: bead.id })
            }),
          )
          break
        case 'C':
          confirm('compact', 'Compact issues closed over 30 days ago, dropping their detail? ⇧C again compacts.', () => {
            void view.apply({ type: 'compact', olderThanDays: 30 })
          })
          break
        case 'j':
        case 'down':
          move(0, 1)
          break
        case 'k':
        case 'up':
          move(0, -1)
          break
        case 'h':
        case 'left':
          move(-1, 0)
          break
        case 'l':
        case 'right':
          move(1, 0)
          break
        case 'tab':
          setReading(false)
          setTab(TABS[(TABS.indexOf(tab) + (key.shift ? 3 : 1)) % 4]!)
          break
        case 'pagedown':
          detailBox.current?.scrollBy(8)
          break
        case 'pageup':
          detailBox.current?.scrollBy(-8)
          break
        case 'return':
          if (tab === 'Epics' && selected && index.children.get(selected.id)?.length)
            setFolded(folded.has(selected.id) ? foldedList.filter((id) => id !== selected.id) : [...foldedList, selected.id])
          else if (inner < 100) setReading(!reading)
          else {
            setDetail(!(detail && selectedId === selected?.id))
            if (selected) setSelected(selected.id)
          }
          break
        case 'escape':
          if (armed) {
            setArmed(null)
            view.setNotice(null)
          } else if (fullDetail) setReading(false)
          else if (query) setQuery('')
          else if (mine) setMine(false)
          else if (graphRoot) setGraphRoot(null)
          else props.close()
          break
        case '?':
          setHelp(true)
          break
        case '/':
          ask('search')
          break
        case 'n':
          ask('new')
          break
        case 'P':
          ask('pour')
          break
        case 'm':
          ask('comment')
          break
        case 'b':
          ask('dep')
          break
        case 'x':
          ask('close')
          break
        case 'f':
          ask('defer')
          break
        case 'v':
          if (sessionRef) setMine(!mine)
          break
        case 'z':
          need((bead) => {
            if (tab === 'Graph') setGraphRoot(graphRoot ? null : index.children.get(bead.id)?.length ? bead.id : (bead.parent ?? null))
          })
          break
        case 'c':
          need((bead) => {
            void view.apply({ type: 'claim', id: bead.id, ...(sessionRef ? { session: { ...sessionRef, at: Date.now() } } : {}) })
          })
          break
        case 'u':
          need((bead) => {
            void view.apply({ type: 'release', id: bead.id })
          })
          break
        case 'o':
          need((bead) => {
            void view.apply({ type: 'reopen', id: bead.id })
          })
          break
        case 'p':
          need((bead) => {
            void view.apply({ type: 'update', id: bead.id, patch: { priority: (bead.priority + 1) % 5 } })
          })
          break
        case 'D':
          need((bead) =>
            confirm(`remove:${bead.id}`, `Remove ${bead.id}${index.children.get(bead.id)?.length ? ' and its children' : ''}? ⇧D again removes.`, () => {
              void view.apply({ type: 'remove', id: bead.id })
            }),
          )
          break
        case 'd':
          need((bead) =>
            confirm(`dispatch:${bead.id}`, `Start a ${session?.provider ?? 'claude'} chat on ${bead.id}? d again starts it.`, () => {
              void view.dispatch(bead.id, session?.provider ?? 'claude')
            }),
          )
          break
        case 't':
          need((bead) =>
            confirm(`team:${bead.id}`, `Hand ${bead.id} to a Coordinator team? This spends model usage. t again starts it.`, () => {
              void view.coordinate(bead.id, session?.provider ?? 'claude')
            }),
          )
          break
        case 's':
          need((bead) => {
            if (sessionRef) void view.apply({ type: 'link', id: bead.id, session: { ...sessionRef, at: Date.now() } })
          })
          break
        case 'i':
          need((bead) => {
            const linked = bead.sessions.at(-1)
            if (linked) services['session-navigation']?.open(linked as never)
            else view.setNotice({ text: `${bead.id} has no linked session.`, failed: false })
          })
          break
        case 'g':
          void view.checkGates()
          break
        default:
          return false
      }
      return true
    })
    return () => registerKeys(null)
  })

  const tone = (bead: Bead) => theme[STATE_TONE[index.state.get(bead.id)!]]
  const row = (bead: Bead, text: string, rowWidth: number, color = theme.text) => {
    const active = selected?.id === bead.id
    return (
      <box
        key={bead.id}
        id={`beads-row-${bead.id}`}
        ref={active ? cursorRow : undefined}
        height={1}
        flexShrink={0}
        flexDirection="row"
        backgroundColor={active ? theme.surface3 : undefined}
        {...rowMouse({ index: 0, selected: active, select: () => select(bead.id), dispatch })}
      >
        <text fg={tone(bead)} wrapMode="none">{`${STATE_GLYPH[index.state.get(bead.id)!]} `}</text>
        <text fg={theme[PRIORITY_TONE[bead.priority]!]} wrapMode="none">{`${bead.priority} `}</text>
        <text fg={active ? theme.cyan : color} wrapMode="none">
          {fitText(text, Math.max(1, rowWidth - 4))}
        </text>
      </box>
    )
  }

  const board = () => {
    const narrow = mainWidth < 84
    const at = Math.max(
      0,
      grid.findIndex((ids) => selected !== null && ids.includes(selected.id)),
    )
    const columns = narrow ? [at] : [0, 1, 2, 3]
    const columnWidth = Math.floor(mainWidth / columns.length)
    return (
      <box flexDirection="row" flexGrow={1} minHeight={0}>
        {columns.map((column) => {
          const key = BOARD_COLUMNS[column]!,
            ids = grid[column] ?? [],
            here = column === at
          return (
            <box key={key} width={columnWidth} flexShrink={0} flexDirection="column" border={['right']} borderColor={here ? theme.cyan : theme.border}>
              <box
                height={1}
                flexShrink={0}
                paddingX={1}
                backgroundColor={here ? theme.surface3 : theme.surface2}
                onMouseDown={() => {
                  if (ids[0]) select(ids[0])
                }}
              >
                <text fg={theme[STATE_TONE[key]]} wrapMode="none">
                  {fitText(`${COLUMN_TITLE[key]} ${ids.length}${narrow ? '  (h/l)' : ''}`, columnWidth - 3)}
                </text>
              </box>
              <scrollbox ref={here ? body : undefined} flexGrow={1} minHeight={1} paddingX={1}>
                {ids.map((id) => {
                  const bead = index.byId.get(id)!,
                    held = index.blockers.get(id)!
                  return (
                    <box key={id} flexDirection="column" flexShrink={0}>
                      {row(bead, bead.title, columnWidth - 3)}
                      <text fg={theme.dim} wrapMode="none">
                        {fitText(
                          `    ${bead.id}${bead.type === 'task' ? '' : ` ${bead.type}`}${bead.assignee ? ` @${bead.assignee}` : ''}${key === 'blocked' && held.length ? ` ⟵ ${held.join(' ')}` : ''}`,
                          columnWidth - 3,
                        )}
                      </text>
                    </box>
                  )
                })}
                {!ids.length ? <text fg={theme.dim}>—</text> : null}
              </scrollbox>
            </box>
          )
        })}
      </box>
    )
  }

  const graph = () => {
    const { layout, drawn } = map!
    const nodeWidth = 28
    const lit = selected ? lineage(selected.id, layout.edges) : new Set<string>()
    const place = selected ? drawn.positions.get(selected.id) : undefined
    const span = Math.max(10, mainWidth - 2)
    const offset = place ? Math.max(0, Math.min(drawn.width - span, place.x - Math.floor((span - nodeWidth) / 2))) : 0
    const loose = grid.at(-1) ?? []
    return (
      <box flexDirection="column" flexGrow={1} minHeight={0} paddingX={1}>
        <box height={1} flexShrink={0}>
          <text fg={theme.dim} wrapMode="none">
            {fitText(
              `${root ? `${root} · ` : ''}${layout.layers.length} waves, each column can run in parallel${layout.critical.length ? ` · critical path ${layout.critical.length} deep` : ''}${offset > 0 ? ' · ‹' : ''}${drawn.width - offset > span ? ' · ›' : ''}`,
              span,
            )}
          </text>
        </box>
        <scrollbox ref={body} flexGrow={1} minHeight={1} {...wheelKeys(dispatch, (step) => detailBox.current?.scrollBy(step))}>
          {drawn.rows.map((cells, y) => {
            let x = 0
            const parts = cells.map((cell) => {
              const start = x,
                chars = Array.from(cell.text)
              x += chars.length
              const text = chars.slice(Math.max(0, offset - start), Math.max(0, offset + span - start)).join('')
              if (!text) return null
              const bead = cell.node ? index.byId.get(cell.node) : undefined
              const isSelected = bead && bead.id === selected?.id
              const color = bead
                ? !shown.has(bead.id)
                  ? theme.dim
                  : isSelected
                    ? theme.cyan
                    : lit.has(bead.id)
                      ? tone(bead)
                      : theme.muted
                : cell.critical
                  ? theme.amber
                  : theme.border2
              return (
                <box
                  key={start}
                  width={Array.from(text).length}
                  height={1}
                  flexShrink={0}
                  backgroundColor={isSelected ? theme.surface3 : undefined}
                  onMouseDown={bead ? () => select(bead.id) : undefined}
                >
                  <text fg={color} wrapMode="none" selectable={false}>
                    {text}
                  </text>
                </box>
              )
            })
            const holds = selected && place?.y === y
            return (
              <box key={y} ref={holds ? cursorRow : undefined} id={`beads-graph-${y}`} height={1} flexShrink={0} flexDirection="row">
                {parts}
              </box>
            )
          })}
          {!layout.layers.length ? (
            <text fg={theme.dim} wrapMode="word">
              No blocking dependencies yet. Press b on an issue to say what it waits on, or P to pour a formula.
            </text>
          ) : null}
          {loose.length ? (
            <box height={2} flexShrink={0} paddingTop={1}>
              <text fg={theme.muted}>No dependencies</text>
            </box>
          ) : null}
          {loose.map((id) => row(index.byId.get(id)!, `${id} ${index.byId.get(id)!.title}`, mainWidth - 3))}
        </scrollbox>
      </box>
    )
  }

  const epics = () => (
    <scrollbox ref={body} flexGrow={1} minHeight={1} paddingX={1}>
      {beadTree(issues, index, folded)
        .filter((item) => shown.has(item.bead.id))
        .map((item) => {
          const { bead } = item,
            total = item.hasChildren ? rollup(bead.id, index) : null
          const bar = total
            ? ` ${progressBar(total.closed, total.total, 10)} ${total.closed}/${total.total}${total.active ? ` ●${total.active}` : ''}${total.ready ? ` ○${total.ready}` : ''}`
            : ''
          const lead = `${'  '.repeat(item.depth)}${item.hasChildren ? (folded.has(bead.id) ? '▸ ' : '▾ ') : '  '}`
          const room = Math.max(8, mainWidth - 6 - bar.length)
          return row(bead, `${fitText(`${lead}${bead.id} ${bead.title}`, room).padEnd(room)}${bar}`, mainWidth - 2, item.hasChildren ? theme.text : theme.muted)
        })}
      {!issues.length ? <text fg={theme.dim}>No issues yet.</text> : null}
    </scrollbox>
  )

  const history = () => {
    const days = timeline(issues, 14)
    const peak = Math.max(1, ...days.map((day) => day.open + day.done))
    const bar = Math.max(10, Math.min(50, mainWidth - 30))
    return (
      <scrollbox ref={body} flexGrow={1} minHeight={1} paddingX={1}>
        <SpanText fg={theme.muted}>
          {'Burn-up, 14 days   '}
          <span fg={theme.green}>█ done</span>
          {'  '}
          <span fg={theme.cyan}>▓ open</span>
          {'   +new -closed'}
        </SpanText>
        {days.map((day) => {
          const done = Math.round((day.done / peak) * bar),
            open = Math.round((day.open / peak) * bar)
          return (
            <box key={day.day} height={1} flexShrink={0} flexDirection="row">
              <text fg={theme.dim}>{`${day.day.slice(5)} `}</text>
              <text fg={theme.green}>{'█'.repeat(done)}</text>
              <text fg={theme.cyan}>{'▓'.repeat(open)}</text>
              <text
                fg={theme.muted}
              >{`${' '.repeat(Math.max(0, bar - done - open))} ${day.created ? `+${day.created} ` : ''}${day.closed ? `-${day.closed}` : ''}`}</text>
            </box>
          )
        })}
        {closers(issues).length ? (
          <text fg={theme.muted}>{`Closed by: ${closers(issues)
            .slice(0, 5)
            .map((item) => `${item.by} ${item.count}`)
            .join(' · ')}`}</text>
        ) : null}
        <text> </text>
        <text fg={theme.muted}>Activity</text>
        {[...(snapshot?.board.events ?? [])]
          .reverse()
          .filter((event) => shown.has(event.id))
          .slice(0, 80)
          .map((event, at) => (
            <box
              key={at}
              height={1}
              flexShrink={0}
              backgroundColor={event.id === selected?.id ? theme.surface3 : undefined}
              onMouseDown={() => select(event.id)}
            >
              <text fg={event.kind === 'closed' ? theme.green : event.kind === 'claimed' ? theme.amber : theme.text} wrapMode="none">
                {fitText(
                  `${new Date(event.at).toLocaleString(undefined, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}  ${event.by} ${event.kind} ${event.id} ${index.byId.get(event.id)?.title ?? ''}`,
                  mainWidth - 3,
                )}
              </text>
            </box>
          ))}
      </scrollbox>
    )
  }

  const detailText = selected ? beadDetail(selected, index) : ''
  const detailPane = (paneWidth: number) => (
    <box width={paneWidth} flexShrink={0} flexDirection="column" paddingX={1} backgroundColor={theme.surface2}>
      <box height={1} flexShrink={0}>
        <text fg={tone(selected!)} wrapMode="none">
          {fitText(
            `${STATE_GLYPH[index.state.get(selected!.id)!]} ${STATE_LABEL[index.state.get(selected!.id)!]}${selected!.sessions.length ? ` · ${selected!.sessions.length} linked` : ''}`,
            paneWidth - 2,
          )}
        </text>
      </box>
      <scrollbox ref={detailBox} flexGrow={1} minHeight={1}>
        <text fg={theme.text} wrapMode="word">
          {detailText}
        </text>
      </scrollbox>
      <box flexShrink={0}>
        <KeyHints hint="e edit · c claim · x close · m note · b blocker · d dispatch" theme={theme} fg={theme.dim} wrap />
      </box>
    </box>
  )

  const summary = `${counts.ready.length} ready · ${counts.active.length} active · ${counts.blocked.length} blocked · ${counts.closed.length} done${query ? ` · /${query}` : ''}${mine ? ' · this session' : ''}`
  return (
    <box
      {...popoverRootProps(!overlay, { top: 1, left: 1, width: w, height: h }, props.zIndex ?? 50)}
      border={overlay}
      borderColor={theme.border2}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={overlay ? ` ◈ Beads · ${services.repository!.cwd.split('/').pop()} ` : undefined}
    >
      {overlay && detach ? <PopoverDetachButton theme={theme} onPress={detach} /> : null}
      <box height={1} flexShrink={0} flexDirection="row" paddingX={1} gap={2} overflow="hidden">
        <ClickableTabs
          tabs={[...TABS]}
          active={TABS.indexOf(tab)}
          theme={theme}
          onSelect={(at) => {
            setReading(false)
            setTab(TABS[at]!)
          }}
        />
        <text fg={theme.muted} wrapMode="none">
          {fitText(summary, Math.max(1, inner - 52))}
        </text>
      </box>
      <box height={1} flexShrink={0} paddingX={1}>
        <text fg={view.notice?.failed ? theme.red : armed ? theme.amber : theme.green} wrapMode="none">
          {fitText(view.busy ? 'Working…' : (view.notice?.text ?? snapshot?.problems[0] ?? ''), inner - 2)}
        </text>
      </box>
      {snapshot && !issues.length && tab !== 'Timeline' ? (
        <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1} paddingX={2}>
          <text fg={theme.text}>No issues in this repository yet</text>
          <text fg={theme.dim} wrapMode="word">
            Beads tracks work with dependencies, so you and your agents can always ask what is ready.
          </text>
          <KeyHints hint="n new issue · P pour a formula (feature, bugfix, release)" theme={theme} fg={theme.cyan} />
        </box>
      ) : (
        <box flexDirection="row" flexGrow={1} minHeight={0} overflow="hidden">
          {fullDetail ? (
            detailPane(inner)
          ) : (
            <box width={mainWidth} flexShrink={0} flexDirection="column" minHeight={0}>
              {tab === 'Board' ? board() : tab === 'Graph' ? graph() : tab === 'Epics' ? epics() : history()}
            </box>
          )}
          {sideDetail ? detailPane(detailWidth) : null}
        </box>
      )}
      {prompt ? (
        <box height={prompt === 'description' ? 8 : 4} flexShrink={0} flexDirection="column" paddingX={1} backgroundColor={theme.surface2}>
          <text fg={theme.cyan} wrapMode="none">
            {fitText(
              `${prompt === 'new' && seed?.description ? '(description from the reply) ' : ''}${PROMPT_LABEL[prompt]}${prompt === 'pour' ? ` (${snapshot?.formulas.map((item) => item.formula).join(', ')})` : ''} · ⏎ save · Esc cancel`,
              inner - 2,
            )}
          </text>
          <textarea
            key={`${prompt}:${selected?.id}:${seed?.at ?? 0}`}
            ref={input}
            focused={focused}
            height={prompt === 'description' ? 6 : 2}
            width="100%"
            initialValue={promptStart}
            onSubmit={submit}
          />
        </box>
      ) : null}
      <box height={1} flexShrink={0} paddingX={1}>
        <KeyHints
          hint={prompt ? '' : 'n new · c claim · x close · d dispatch · / search · ? help · esc close'}
          theme={theme}
          fg={theme.dim}
          width={inner - 2}
        />
      </box>
      {help ? (
        <ShortcutHelp
          title="Beads shortcuts"
          groups={HELP}
          theme={theme}
          width={inner}
          height={h - (overlay ? 2 : 0)}
          scrollRef={helpScroll}
          onClose={() => setHelp(false)}
        />
      ) : null}
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'beads', views: { beads: Beads } }
