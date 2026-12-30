/** @jsxImportSource @opentui/react */
import { SpanText } from '../../../tui/opentui/shell/sdk'
import { useBackgroundRead } from '../../../lib/plugins/backgroundRead'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { ClockCells, useBeatValue, useTuiIcons, useWindowVisible, KeyHints, wheelKeys } from '../../../tui/opentui/shell/sdk'
import { mixHexColor, railFillColor } from '../../../tui/opentui/shell/sdkViews'
import { PLUGIN_API_VERSION, type PluginViewModule, type PluginWidgetModule } from '../../../lib/plugins/types'
import type { GitSummary } from '../../../lib/gitProvider'
import {
  fitText,
  MODAL_CONTENT_Z_INDEX,
  iconSetSegmentCaps,
  tuiIcon,
  type TuiPluginView,
  type TuiPluginViewProps,
  type TuiPluginWidget,
  type TuiPluginWidgetProps,
} from '../../../tui/opentui/shell/sdk'
import { availableActions, elapsedLabel, orderWaiting, READING_MIN_COLUMNS, overviewSegments, runOmniAction } from '../model'
import { useOmniLive, useStopArm } from '../useOmniLive'
import { useOmniSearch } from '../useOmniSearch'
import { SEARCH_LIST_LIMIT, SEARCH_PLACEHOLDER } from '../search'
import { gitActions } from '../gitActions'
import {
  isPinned,
  isPinnedId,
  mergeVisibleLayout,
  moveLayoutItem,
  OMNI_BACKGROUND_FILLS,
  omniGlyph,
  omniItemLabel,
  togglePin,
  toggleLayoutItem,
  useOmniLayout,
  useOmniLayoutProfile,
  visibleLayout,
  type OmniLayout,
} from '../layout'
import { omniLayoutStore } from './storage'
import { sessionTrail } from '../navigation'
import { useSessionTrail } from '../useSessionTrail'

const SEARCH_ROWS = 12
/** Items drawn with another surface's icon in the view's icon set. */
const ICON_IDS: Record<string, string> = {
  'search-box': 'index-search',
  history: 'index-search',
  spaces: 'layout',
  'linked-pr': 'pull-requests',
  usage: 'analytics',
  waiting: 'attention',
  'omni-bar-git': 'dropdown',
}
export function OmniBar({ services, theme, width, height }: TuiPluginWidgetProps) {
  const overview = services?.['shell-overview']
  const { items: layout, appearance } = useOmniLayoutProfile(omniLayoutStore, overview?.snapshot.spaces?.id)
  const stopArm = useStopArm(overview?.snapshot.sessionKey ?? null, overview?.snapshot.running ?? false)
  const cwd = overview?.snapshot.cwd ?? ''
  const readGit = overview?.readGit
  const [hovered, setHovered] = useState<string | null>(null)
  const running = overview?.snapshot.running ?? false
  const startedAt = overview?.snapshot.startedAt ?? null
  // A git process a read (shared with the composer through the cache): less often while the answer does not change, as the composer does.
  const { value: gitSummary } = useBackgroundRead(() => readGit!(cwd), {
    plugin: 'omni-bar',
    place: cwd,
    enabled: Boolean(cwd && readGit),
    every: (summary, same) => (summary ? Math.min(5_000 * 2 ** same, 30_000) : 30_000),
  })
  // The bar is laid out again only when the running time takes more or fewer cells; the seconds move by themselves.
  const windowVisible = useWindowVisible()
  const elapsed = () => (running ? elapsedLabel(startedAt, Date.now()) : '')
  useBeatValue(1_000, windowVisible && running && startedAt !== null, () => elapsed().length)
  const nav = useSessionTrail(overview, layout)
  const live = useOmniLive(overview, layout, width >= READING_MIN_COLUMNS)
  if (!overview) return null
  const caps = appearance.separators ? iconSetSegmentCaps(overview.terminalIconSet) : null
  const fill = appearance.fill === 'default' ? theme.surface2 : railFillColor(theme, appearance.fill)
  const raised = appearance.fill === 'default' ? theme.surface3 : (mixHexColor(theme.surface3, fill, 0.4) ?? theme.surface3)
  const segments = overviewSegments(
    overview.snapshot,
    gitSummary,
    width,
    Date.now(),
    overview.commands?.ids,
    layout,
    (id) => tuiIcon(overview.terminalIconSet, (ICON_IDS[id] ?? id) as Parameters<typeof tuiIcon>[1], omniGlyph(id)),
    nav,
    { ...live, stop: overview.stop && overview.snapshot.running ? (stopArm.armed ? 'armed' : 'ready') : undefined },
  )
  // Keep attention and command access intact; the repository/activity share the rest.
  // Attention, commands and the shortcuts keep their own width; the repository and activity share the rest.
  const flexible = (segment: { action: string }) => segment.action === 'repository' || segment.action === 'session' || segment.action === 'search'
  const fixedWidth = segments.filter((segment) => !flexible(segment)).reduce((sum, item) => sum + item.text.length + 2, 0)
  const contextWidth = Math.max(0, width - fixedWidth)
  const flexibleCount = segments.filter(flexible).length
  const cellsOf = segments.map((segment) => (flexible(segment) ? 0 : Math.min(width, segment.text.length + 2)))
  const flexibleAt = segments.flatMap((segment, index) => (flexible(segment) ? [index] : []))
  flexibleAt.forEach((index, order) => {
    cellsOf[index] = Math.floor(contextWidth / flexibleCount) + (order === 0 ? contextWidth % flexibleCount : 0)
  })
  const backgrounds = segments.map((segment, index) => {
    if (!appearance.separators) return fill
    if ((hovered === segment.action && !segment.disabled) || (caps && index % 2 === 0)) return raised
    return segment.action === 'search' && appearance.fill === 'default' ? theme.bg : fill
  })
  // A right click anywhere on the bar (segments let it bubble) opens its customization.
  const customize = () => {
    if (overview.commands?.ids.includes('omni-bar-settings')) overview.commands.run('omni-bar-settings')
  }
  const border = appearance.border === true && height >= 2
  return (
    <box
      id="omni-bar"
      width={width}
      height={border ? 2 : 1}
      flexShrink={0}
      flexDirection="row"
      backgroundColor={fill}
      overflow="hidden"
      onMouseDown={(event) => {
        if (event.button === 2) {
          event.stopPropagation()
          customize()
        }
      }}
    >
      {segments.map((segment, index) => {
        const cells = cellsOf[index]!
        const nextFill = backgrounds[index + 1] ?? fill
        const time = segment.action === 'session' ? elapsed() : ''
        const color =
          segment.tone === 'bad'
            ? theme.red
            : segment.tone === 'warn'
              ? theme.amber
              : segment.tone === 'good'
                ? theme.green
                : segment.disabled
                  ? theme.dim
                  : segment.action === 'search' && hovered !== 'search'
                    ? theme.muted
                    : segment.action === 'attention' && overview.snapshot.attentionCount
                      ? theme.amber
                      : segment.action === 'commands' || hovered === segment.action
                        ? theme.cyan
                        : theme.text
        return (
          <box
            key={segment.action}
            id={`omni-bar:${segment.action}`}
            width={cells}
            height={1}
            flexShrink={0}
            backgroundColor={backgrounds[index]}
            onMouseOver={() => setHovered(segment.action)}
            onMouseOut={() => setHovered((current) => (current === segment.action ? null : current))}
            onMouseDown={(event) => {
              if (event.button === 0) {
                event.stopPropagation()
                if (segment.disabled) return
                if (segment.action === 'stop') stopArm.press(() => runOmniAction(overview, 'stop'))
                else runOmniAction(overview, segment.action)
              }
            }}
          >
            <SpanText fg={color} wrapMode="none" selectable={false}>
              {cells > 1 && caps && backgrounds[index] !== nextFill ? (
                <>
                  {fitText(` ${segment.text}`, cells - 1)}
                  <span fg={backgrounds[index]} bg={nextFill}>
                    {caps.right}
                  </span>
                </>
              ) : (
                fitText(` ${segment.text} `, cells)
              )}
            </SpanText>
            {time && segment.text.length + 2 <= cells ? (
              <ClockCells text={time} read={elapsed} fg={color} active={windowVisible} left={1 + segment.text.length - time.length} />
            ) : null}
          </box>
        )
      })}
      {border ? (
        <text id="omni-bar:border" position="absolute" top={1} left={0} width={width} height={1} fg={theme.border} bg={fill} wrapMode="none" selectable={false}>
          {'─'.repeat(width)}
        </text>
      ) : null}
    </box>
  )
}

export function OmniActions({ services, theme, width, height, registerKeys, close }: TuiPluginViewProps) {
  const overview = services['shell-overview']
  const actions = overview ? availableActions(overview) : []
  const [cursor, setCursor] = useState(0)
  const selected = Math.min(cursor, Math.max(0, actions.length - 1))
  const activate = (index: number) => {
    const action = actions[index]
    if (overview && action) {
      close()
      runOmniAction(overview, action.id)
    }
  }
  useEffect(() => {
    registerKeys((key) => {
      if (key.name === 'escape') {
        close()
        return true
      }
      if (key.name === 'down' || key.sequence === 'j') {
        setCursor((selected + 1) % Math.max(1, actions.length))
        return true
      }
      if (key.name === 'up' || key.sequence === 'k') {
        setCursor((selected + actions.length - 1) % Math.max(1, actions.length))
        return true
      }
      if (key.name === 'return') {
        activate(selected)
        return true
      }
      return true
    })
    return () => registerKeys(null)
  })
  const popWidth = Math.max(1, Math.min(width - 2, 56))
  const popHeight = Math.min(height, actions.length + 3)
  const visibleRows = Math.max(0, popHeight - 3)
  const start = Math.max(0, selected - visibleRows + 1)
  return (
    <box
      id="omni-bar-actions"
      position="absolute"
      top={Math.max(0, Math.floor((height - popHeight) / 2))}
      left={Math.max(0, Math.floor((width - popWidth) / 2))}
      width={popWidth}
      height={popHeight}
      zIndex={MODAL_CONTENT_Z_INDEX}
      border
      borderStyle="single"
      borderColor={theme.border2}
      backgroundColor={theme.surface}
      flexDirection="column"
      overflow="hidden"
      title=" Omni bar actions "
    >
      {actions.slice(start, start + visibleRows).map((action, offset) => {
        const index = start + offset
        return (
          <box
            key={action.id}
            height={1}
            flexShrink={0}
            backgroundColor={selected === index ? theme.surface2 : theme.surface}
            onMouseOver={() => setCursor(index)}
            onMouseDown={(event) => {
              if (event.button === 0) {
                event.stopPropagation()
                activate(index)
              }
            }}
          >
            <text fg={selected === index ? theme.cyan : theme.text} wrapMode="none" selectable={false}>
              {fitText(
                ` ${selected === index ? '›' : ' '} ${overview?.barItems?.find((item) => `bar:${item.key}` === action.id)?.glyph ?? omniGlyph(action.id)} ${action.label}`,
                popWidth - 2,
              )}
            </text>
          </box>
        )
      })}
      <KeyHints hint={' ↑↓ select · Enter open · Esc close'} theme={theme} fg={theme.dim} width={popWidth - 2} />
    </box>
  )
}

export function OmniWaiting({ services, theme, width, height, registerKeys, close }: TuiPluginViewProps) {
  const overview = services['shell-overview']
  const waiting = orderWaiting(overview?.snapshot.waiting ?? [])
  const rows = [
    ...waiting.map((entry) => ({ key: entry.key, text: [entry.title, entry.detail].filter(Boolean).join(' · ') })),
    { key: '', text: 'Open attention inbox' },
  ]
  const [cursor, setCursor] = useState(0)
  const selected = Math.min(cursor, rows.length - 1)
  const activate = (index: number) => {
    const row = rows[index]
    if (!overview || !row) return
    close()
    if (row.key) overview.openWaiting?.(row.key)
    else overview.run('attention')
  }
  useEffect(() => {
    registerKeys((key) => {
      if (key.name === 'escape' || key.sequence === 'q') close()
      else if (key.name === 'down' || key.sequence === 'j') setCursor((selected + 1) % rows.length)
      else if (key.name === 'up' || key.sequence === 'k') setCursor((selected + rows.length - 1) % rows.length)
      else if (key.name === 'return') activate(selected)
      return true
    })
    return () => registerKeys(null)
  })
  const popWidth = Math.max(1, Math.min(width - 2, 76))
  const popHeight = Math.min(height, rows.length + 3)
  const visibleRows = Math.max(0, popHeight - 3)
  const start = Math.max(0, selected - visibleRows + 1)
  return (
    <box
      id="omni-bar-waiting"
      position="absolute"
      top={Math.max(0, Math.floor((height - popHeight) / 2))}
      left={Math.max(0, Math.floor((width - popWidth) / 2))}
      width={popWidth}
      height={popHeight}
      zIndex={MODAL_CONTENT_Z_INDEX}
      border
      borderStyle="single"
      borderColor={theme.border2}
      backgroundColor={theme.surface}
      flexDirection="column"
      overflow="hidden"
      title=" Sessions that need you "
    >
      {rows.slice(start, start + visibleRows).map((row, offset) => {
        const index = start + offset
        return (
          <box
            key={row.key || 'inbox'}
            id={`omni-bar-waiting:${index}`}
            height={1}
            flexShrink={0}
            backgroundColor={selected === index ? theme.surface2 : theme.surface}
            onMouseOver={() => setCursor(index)}
            onMouseDown={(event) => {
              if (event.button === 0) {
                event.stopPropagation()
                activate(index)
              }
            }}
          >
            <text fg={selected === index ? theme.cyan : row.key ? theme.text : theme.muted} wrapMode="none" selectable={false}>
              {fitText(` ${selected === index ? '›' : ' '} ${row.text}`, popWidth - 2)}
            </text>
          </box>
        )
      })}
      <KeyHints hint={' ↑↓ select · Enter open · Esc close'} theme={theme} fg={theme.dim} width={popWidth - 2} />
    </box>
  )
}

export function OmniSearch({ services, theme, width, height, registerKeys, close }: TuiPluginViewProps) {
  const icons = useTuiIcons()
  const overview = services['shell-overview']
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  useSyncExternalStore(sessionTrail.subscribe, sessionTrail.version, sessionTrail.version)
  const popWidth = Math.max(1, Math.min(width - 4, 90))
  const popHeight = Math.max(4, Math.min(height, SEARCH_ROWS + 4))
  const { rows, empty } = useOmniSearch(overview, query, SEARCH_LIST_LIMIT)
  const selected = Math.max(0, Math.min(cursor, rows.length - 1))
  // The list scrolls: the window follows the cursor, and the wheel moves the window.
  const visibleRows = Math.max(1, popHeight - 4)
  const [top, setTop] = useState(0)
  const maxTop = Math.max(0, rows.length - visibleRows)
  const start = Math.min(maxTop, Math.max(selected - visibleRows + 1, Math.min(top, selected)))
  if (start !== top) setTop(start)
  const scroll = (direction: -1 | 1) => {
    const next = Math.max(0, Math.min(maxTop, start + direction * 3))
    setTop(next)
    setCursor(Math.max(next, Math.min(next + visibleRows - 1, selected)))
  }
  const activate = (index: number) => {
    const row = rows[index]
    if (!row) return
    close()
    row.run()
  }
  useEffect(() => {
    registerKeys((key) => {
      if (key.name === 'escape') close()
      else if (key.name === 'down' || (key.ctrl && key.name === 'n')) setCursor(rows.length ? (selected + 1) % rows.length : 0)
      else if (key.name === 'up' || (key.ctrl && key.name === 'p')) setCursor(rows.length ? (selected + rows.length - 1) % rows.length : 0)
      else if (key.name === 'return') activate(selected)
      else if (key.name === 'backspace') {
        setQuery((value) => Array.from(value).slice(0, -1).join(''))
        setCursor(0)
      } else if (key.ctrl && key.name === 'u') {
        setQuery('')
        setCursor(0)
      } else if (!key.ctrl && key.sequence && !/[\u0000-\u001f\u007f]/.test(key.sequence)) {
        setQuery((value) => value + key.sequence)
        setCursor(0)
      }
      return true
    })
    return () => registerKeys(null)
  })
  // A scrollbar column appears only when the results overflow.
  const overflowing = rows.length > visibleRows
  const listWidth = popWidth - 2 - (overflowing ? 1 : 0)
  const thumbRows = overflowing ? Math.max(1, Math.round((visibleRows * visibleRows) / rows.length)) : 0
  const thumbTop = overflowing && maxTop > 0 ? Math.round((start / maxTop) * (visibleRows - thumbRows)) : 0
  const jumpTo = (trackRow: number) => {
    const next = Math.max(0, Math.min(maxTop, Math.round((trackRow / Math.max(1, visibleRows - 1)) * maxTop)))
    setTop(next)
    setCursor(Math.max(next, Math.min(next + visibleRows - 1, selected)))
  }
  const detailWidth = Math.min(28, Math.floor(listWidth / 3))
  return (
    <box
      id="omni-bar-search"
      position="absolute"
      top={0}
      left={Math.max(0, Math.floor((width - popWidth) / 2))}
      width={popWidth}
      height={popHeight}
      zIndex={MODAL_CONTENT_Z_INDEX}
      border
      borderStyle="single"
      borderColor={theme.cyan}
      backgroundColor={theme.surface}
      flexDirection="column"
      overflow="hidden"
      title={rows.length > visibleRows ? ` Search · ${selected + 1} of ${rows.length} ` : ' Search '}
    >
      <text fg={theme.text} wrapMode="none" selectable={false}>
        {fitText(` ${icons.g('⌕')} ${query}▏${query ? '' : SEARCH_PLACEHOLDER}`, popWidth - 2)}
      </text>
      {rows.length === 0 ? (
        <text fg={theme.muted} wrapMode="none">
          {fitText(`   ${empty}`, popWidth - 2)}
        </text>
      ) : (
        <box id="omni-bar-search:results" height={Math.min(visibleRows, rows.length)} flexShrink={0} flexDirection="row" {...wheelKeys(() => {}, scroll)}>
          <box width={listWidth} flexShrink={0} flexDirection="column">
            {rows.slice(start, start + visibleRows).map((row, offset) => {
              const index = start + offset
              return (
                <box
                  key={row.key}
                  id={`omni-bar-search:result:${index}`}
                  height={1}
                  flexShrink={0}
                  flexDirection="row"
                  backgroundColor={selected === index ? theme.surface2 : theme.surface}
                  onMouseOver={() => setCursor(index)}
                  onMouseDown={(event) => {
                    if (event.button === 0) {
                      event.stopPropagation()
                      activate(index)
                    }
                  }}
                >
                  <box width={listWidth - detailWidth} flexShrink={0}>
                    <text fg={selected === index ? theme.cyan : theme.text} wrapMode="none" selectable={false}>
                      {fitText(` ${selected === index ? '›' : ' '} ${row.title}`, listWidth - detailWidth)}
                    </text>
                  </box>
                  <text fg={theme.muted} wrapMode="none" selectable={false}>
                    {fitText(` ${row.detail}`, detailWidth)}
                  </text>
                </box>
              )
            })}
          </box>
          {overflowing ? (
            <box id="omni-bar-search:scrollbar" width={1} flexShrink={0} flexDirection="column">
              {Array.from({ length: visibleRows }, (_, row) => {
                const thumb = row >= thumbTop && row < thumbTop + thumbRows
                return (
                  <text
                    key={row}
                    fg={thumb ? theme.cyan : theme.border2}
                    wrapMode="none"
                    selectable={false}
                    onMouseDown={(event) => {
                      if (event.button === 0) {
                        event.stopPropagation()
                        jumpTo(row)
                      }
                    }}
                  >
                    {thumb ? '┃' : '│'}
                  </text>
                )
              })}
            </box>
          ) : null}
        </box>
      )}
      <KeyHints hint={' ↑↓ select · Enter open · Esc close'} theme={theme} fg={theme.dim} width={popWidth - 2} />
    </box>
  )
}

/** A short list picked with the arrows: the Git actions. */
export function OmniGit({ services, theme, width, height, registerKeys, close }: TuiPluginViewProps) {
  const overview = services['shell-overview']
  const [git, setGit] = useState<GitSummary | null>(null)
  const cwd = overview?.snapshot.cwd ?? ''
  const readGit = overview?.readGit
  useEffect(() => {
    let live = true
    if (cwd)
      void readGit?.(cwd).then(
        (summary) => {
          if (live) setGit(summary)
        },
        () => {},
      )
    return () => {
      live = false
    }
  }, [cwd, readGit])
  const rows = overview ? gitActions(overview, git) : []
  const [cursor, setCursor] = useState(0)
  const selected = Math.max(0, Math.min(cursor, rows.length - 1))
  const activate = (index: number) => {
    const row = rows[index]
    if (row) {
      close()
      row.run()
    }
  }
  useEffect(() => {
    registerKeys((key) => {
      if (key.name === 'escape' || key.sequence === 'q') close()
      else if (key.name === 'down' || key.sequence === 'j') setCursor((selected + 1) % Math.max(1, rows.length))
      else if (key.name === 'up' || key.sequence === 'k') setCursor((selected + rows.length - 1) % Math.max(1, rows.length))
      else if (key.name === 'return') activate(selected)
      return true
    })
    return () => registerKeys(null)
  })
  const popWidth = Math.max(1, Math.min(width - 2, 66))
  const popHeight = Math.min(height, rows.length + 3)
  const visibleRows = Math.max(0, popHeight - 3)
  const start = Math.max(0, selected - visibleRows + 1)
  return (
    <box
      id="omni-bar-git"
      position="absolute"
      top={Math.max(0, Math.floor((height - popHeight) / 2))}
      left={Math.max(0, Math.floor((width - popWidth) / 2))}
      width={popWidth}
      height={popHeight}
      zIndex={MODAL_CONTENT_Z_INDEX}
      border
      borderStyle="single"
      borderColor={theme.border2}
      backgroundColor={theme.surface}
      flexDirection="column"
      overflow="hidden"
      title=" Git actions "
    >
      {rows.slice(start, start + visibleRows).map((row, offset) => {
        const index = start + offset
        return (
          <box
            key={row.id}
            id={`omni-bar-git:${row.id}`}
            height={1}
            flexShrink={0}
            backgroundColor={selected === index ? theme.surface2 : theme.surface}
            onMouseOver={() => setCursor(index)}
            onMouseDown={(event) => {
              if (event.button === 0) {
                event.stopPropagation()
                activate(index)
              }
            }}
          >
            <text fg={selected === index ? theme.cyan : theme.text} wrapMode="none" selectable={false}>
              {fitText(` ${selected === index ? '›' : ' '} ${row.label}`, popWidth - 2)}
            </text>
          </box>
        )
      })}
      <KeyHints hint={' ↑↓ select · Enter open · Esc close'} theme={theme} fg={theme.dim} width={popWidth - 2} />
    </box>
  )
}

export function OmniPin({ services, theme, width, height, registerKeys, close }: TuiPluginViewProps) {
  const overview = services['shell-overview']
  const scope = overview?.snapshot.spaces?.id
  const layout = useOmniLayout(omniLayoutStore, scope)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const rows = [...(overview?.commands?.list?.() ?? [])]
    .filter((command) => words.every((word) => `${command.label} ${command.id}`.toLowerCase().includes(word)))
    .sort((a, b) => Number(!isPinned(layout, a.id)) - Number(!isPinned(layout, b.id)) || a.label.localeCompare(b.label))
  const selected = Math.max(0, Math.min(cursor, rows.length - 1))
  const toggle = (index: number) => {
    const row = rows[index]
    if (row) omniLayoutStore.set(togglePin(layout, row.id), scope)
  }
  useEffect(() => {
    registerKeys((key) => {
      if (key.name === 'escape') close()
      else if (key.name === 'down' || (key.ctrl && key.name === 'n')) setCursor(rows.length ? (selected + 1) % rows.length : 0)
      else if (key.name === 'up' || (key.ctrl && key.name === 'p')) setCursor(rows.length ? (selected + rows.length - 1) % rows.length : 0)
      // Pinning moves a command to the top, so the cursor stays put and the list does the moving.
      else if (key.name === 'return') toggle(selected)
      else if (key.name === 'backspace') {
        setQuery((value) => Array.from(value).slice(0, -1).join(''))
        setCursor(0)
      } else if (key.ctrl && key.name === 'u') {
        setQuery('')
        setCursor(0)
      } else if (!key.ctrl && key.sequence && !/[\u0000-\u001f\u007f]/.test(key.sequence)) {
        setQuery((value) => value + key.sequence)
        setCursor(0)
      }
      return true
    })
    return () => registerKeys(null)
  })
  const popWidth = Math.max(1, Math.min(width - 2, 66))
  const popHeight = Math.max(4, Math.min(height, 16))
  const visibleRows = Math.max(0, popHeight - 4)
  const start = Math.max(0, Math.min(selected - visibleRows + 1, rows.length - visibleRows))
  return (
    <box
      id="omni-bar-pin"
      position="absolute"
      top={Math.max(0, Math.floor((height - popHeight) / 2))}
      left={Math.max(0, Math.floor((width - popWidth) / 2))}
      width={popWidth}
      height={popHeight}
      zIndex={MODAL_CONTENT_Z_INDEX}
      border
      borderStyle="single"
      borderColor={theme.border2}
      backgroundColor={theme.surface}
      flexDirection="column"
      overflow="hidden"
      title=" Pin a command "
    >
      <text fg={theme.text} wrapMode="none" selectable={false}>
        {fitText(` ${query}▏${query ? '' : 'Type a command name'}`, popWidth - 2)}
      </text>
      {rows.length === 0 ? (
        <text fg={theme.muted} wrapMode="none">
          {fitText('   No commands match', popWidth - 2)}
        </text>
      ) : (
        rows.slice(start, start + visibleRows).map((row, offset) => {
          const index = start + offset
          return (
            <box
              key={row.id}
              id={`omni-bar-pin:${row.id}`}
              height={1}
              flexShrink={0}
              backgroundColor={selected === index ? theme.surface2 : theme.surface}
              onMouseOver={() => setCursor(index)}
              onMouseDown={(event) => {
                if (event.button === 0) {
                  event.stopPropagation()
                  setCursor(index)
                  toggle(index)
                }
              }}
            >
              <text fg={selected === index ? theme.cyan : theme.text} wrapMode="none" selectable={false}>
                {fitText(` ${selected === index ? '›' : ' '} [${isPinned(layout, row.id) ? 'x' : ' '}] ${row.label}`, popWidth - 2)}
              </text>
            </box>
          )
        })
      )}
      <KeyHints hint={' ↑↓ select · Enter pin or unpin · Esc close'} theme={theme} fg={theme.dim} width={popWidth - 2} />
    </box>
  )
}

export function OmniSettings({ services, theme, width, height, registerKeys, close }: TuiPluginViewProps) {
  const overview = services['shell-overview']
  const spaceId = overview?.snapshot.spaces?.id
  const { items: stored, appearance } = useOmniLayoutProfile(omniLayoutStore, spaceId)
  const fillIndex = OMNI_BACKGROUND_FILLS.findIndex((option) => option.value === appearance.fill)
  const cycleFill = (step: number) => {
    const next = OMNI_BACKGROUND_FILLS[(fillIndex + step + OMNI_BACKGROUND_FILLS.length) % OMNI_BACKGROUND_FILLS.length]!
    omniLayoutStore.setAppearance({ fill: next.value }, spaceId)
  }
  const toggleSeparators = () => omniLayoutStore.setAppearance({ separators: !appearance.separators }, spaceId)
  const toggleBorder = () => omniLayoutStore.setAppearance({ border: !appearance.border }, spaceId)
  const own = spaceId ? omniLayoutStore.hasOwn(spaceId) : false
  const offered = overview?.barItems ?? []
  const layout = visibleLayout(stored, offered)
  const commands = overview?.commands?.list?.() ?? []
  const save = (next: OmniLayout) => omniLayoutStore.set(mergeVisibleLayout(stored, next, offered), spaceId)
  const toggleOwn = () => {
    if (spaceId) omniLayoutStore.setOwn(spaceId, !own)
  }
  const unpin = (index: number) => {
    const item = layout[index]
    if (item && isPinnedId(item.id)) save(layout.filter((other) => other.id !== item.id))
  }
  const pin = () => {
    if (overview?.commands?.ids.includes('omni-bar-pin')) {
      close()
      overview.commands.run('omni-bar-pin')
    }
  }
  const glyphOf = (id: string) => offered.find((item) => item.key === id)?.glyph ?? omniGlyph(id)
  const [cursor, setCursor] = useState(0)
  const selected = Math.min(cursor, layout.length - 1)
  useEffect(() => {
    registerKeys((key) => {
      if (key.name === 'escape' || key.sequence === 'q') {
        close()
        return true
      }
      if (key.name === 'down' || key.sequence === 'j' || key.sequence === 'J') {
        if (key.shift || key.sequence === 'J') {
          save(moveLayoutItem(layout, selected, 1))
          setCursor(Math.min(layout.length - 1, selected + 1))
        } else setCursor((selected + 1) % layout.length)
        return true
      }
      if (key.name === 'up' || key.sequence === 'k' || key.sequence === 'K') {
        if (key.shift || key.sequence === 'K') {
          save(moveLayoutItem(layout, selected, -1))
          setCursor(Math.max(0, selected - 1))
        } else setCursor((selected + layout.length - 1) % layout.length)
        return true
      }
      if (key.name === 'return' || key.sequence === ' ') {
        save(toggleLayoutItem(layout, selected))
        return true
      }
      if (key.sequence === 'r') {
        omniLayoutStore.reset(spaceId)
        return true
      }
      if (key.sequence === 'f' || key.sequence === 'F') cycleFill(key.sequence === 'F' ? -1 : 1)
      if (key.sequence === 'd') toggleSeparators()
      if (key.sequence === 'b') toggleBorder()
      if (key.sequence === 's') toggleOwn()
      if (key.sequence === 'p') pin()
      if (key.sequence === 'x') unpin(selected)
      return true
    })
    return () => registerKeys(null)
  })
  const popWidth = Math.max(1, Math.min(width - 2, 60))
  const fixedRows = spaceId ? 8 : 7
  const popHeight = Math.min(height, layout.length + fixedRows)
  const visibleRows = Math.max(0, popHeight - fixedRows)
  const start = Math.max(0, Math.min(selected - visibleRows + 1, layout.length - visibleRows))
  return (
    <box
      id="omni-bar-settings"
      position="absolute"
      top={Math.max(0, Math.floor((height - popHeight) / 2))}
      left={Math.max(0, Math.floor((width - popWidth) / 2))}
      width={popWidth}
      height={popHeight}
      zIndex={MODAL_CONTENT_Z_INDEX}
      border
      borderStyle="single"
      borderColor={theme.border2}
      backgroundColor={theme.surface}
      flexDirection="column"
      overflow="hidden"
      title=" Customize omni bar "
    >
      <box
        id="omni-bar-settings:fill"
        height={1}
        flexShrink={0}
        onMouseDown={(event) => {
          if (event.button === 0 || event.button === 2) {
            event.stopPropagation()
            cycleFill(event.button === 2 ? -1 : 1)
          }
        }}
      >
        <text fg={theme.cyan} wrapMode="none" selectable={false}>
          {fitText(` f/F  Background fill  ‹ ${OMNI_BACKGROUND_FILLS[fillIndex]?.label} ›`, popWidth - 2)}
        </text>
      </box>
      <box
        id="omni-bar-settings:separators"
        height={1}
        flexShrink={0}
        onMouseDown={(event) => {
          if (event.button === 0) {
            event.stopPropagation()
            toggleSeparators()
          }
        }}
      >
        <text fg={theme.cyan} wrapMode="none" selectable={false}>
          {fitText(` [${appearance.separators ? 'x' : ' '}] d  Icon set separators`, popWidth - 2)}
        </text>
      </box>
      <box
        id="omni-bar-settings:border"
        height={1}
        flexShrink={0}
        onMouseDown={(event) => {
          if (event.button === 0) {
            event.stopPropagation()
            toggleBorder()
          }
        }}
      >
        <text fg={theme.cyan} wrapMode="none" selectable={false}>
          {fitText(` [${appearance.border ? 'x' : ' '}] b  Bottom border`, popWidth - 2)}
        </text>
      </box>
      {layout.slice(start, start + visibleRows).map((item, offset) => {
        const index = start + offset
        return (
          <box
            key={item.id}
            height={1}
            flexShrink={0}
            backgroundColor={selected === index ? theme.surface2 : theme.surface}
            onMouseOver={() => setCursor(index)}
            onMouseDown={(event) => {
              if (event.button === 0) {
                event.stopPropagation()
                setCursor(index)
                save(toggleLayoutItem(layout, index))
              }
            }}
          >
            <text fg={!item.enabled ? theme.dim : selected === index ? theme.cyan : theme.text} wrapMode="none" selectable={false}>
              {fitText(
                ` ${selected === index ? '›' : ' '} [${item.enabled ? 'x' : ' '}] ${isPinnedId(item.id) ? omniGlyph('omni-bar-pin') : glyphOf(item.id)} ${omniItemLabel(item.id, offered, commands)}`,
                popWidth - 2,
              )}
            </text>
          </box>
        )
      })}
      {spaceId ? (
        <box
          id="omni-bar-settings:own"
          height={1}
          flexShrink={0}
          onMouseDown={(event) => {
            if (event.button === 0) {
              event.stopPropagation()
              toggleOwn()
            }
          }}
        >
          <text fg={theme.muted} wrapMode="none" selectable={false}>
            {fitText(` [${own ? 'x' : ' '}] s  This Space has its own layout`, popWidth - 2)}
          </text>
        </box>
      ) : null}
      <KeyHints hint={' Space toggle · ⇧↑↓ move · p pin · x unpin · r reset · Esc'} theme={theme} fg={theme.dim} width={popWidth - 2} />
      <text fg={theme.dim} wrapMode="none">
        {fitText(' Commands… is always shown, last.', popWidth - 2)}
      </text>
    </box>
  )
}

export const widgets: PluginWidgetModule<TuiPluginWidget> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'omni-bar',
  widgets: { overview: OmniBar },
}
export const module: PluginViewModule<TuiPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'omni-bar',
  views: {
    'omni-bar-actions': OmniActions,
    'omni-bar-settings': OmniSettings,
    'omni-bar-search': OmniSearch,
    'omni-bar-waiting': OmniWaiting,
    'omni-bar-git': OmniGit,
    'omni-bar-pin': OmniPin,
  },
}
