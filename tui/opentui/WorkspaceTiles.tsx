/** @jsxImportSource @opentui/react */
import { memo, useEffect, useRef, type ReactNode } from 'react'
import { TextAttributes, type MouseEvent, type ScrollBoxRenderable } from '@opentui/core'
import type { TuiThemePalette } from '../theme'
import { sessionProviderLabel } from './app/pickers'
import { sidebarQuietColor } from './app/SidebarChrome'
import { firstAsked, overviewColumns, tileHeading } from '../../lib/spaces/cards'
import { mixHexColor } from './app/transcriptStyle'
import { ScrollRows } from './ScrollRows'
import type { SpacesController } from './spacesStore'
import { fitText, textWidth } from './textLayout'
import { stackedPlaces, windowPlaces, type WindowPlace } from './windowPlaces'
import type { OverviewNode, OverviewRow } from './workspaceOverviewData'

const GAP = 2
const MIN_TILE = 36
/** A window narrower than this cannot show what it is, so a tile with one stacks its windows instead. */
const READABLE = 20
const MAX_TILE = 72
/** How many windows that are not on the screen (hidden, too many to fit, or shelved) a tile shows at once. */
const LISTED = 4
/** A tile's own lines: its border and its name. */
const FRAME = 3
const SMALLEST_MAP = 5
const EMPTY = 5

/** One workspace of the overview. `rows` are its windows a search left, the first at `from + 1` of all rows. */
export type Tile = {
  id: string
  node: OverviewNode
  heading: ReturnType<typeof tileHeading>
  from: number
  rows: OverviewRow[]
  places: WindowPlace[]
  /** Those of `rows` no window on the map holds. */
  listed: OverviewRow[]
}

export const overviewSelectionKey = (node: OverviewNode) => `${node.workspaceId ?? ''}\u0000${node.target ?? ''}`
/** Who runs a window's session. */
export const windowAbout = (node: OverviewNode): string => (node.session ? sessionProviderLabel(node.session) : '')

/** The workspaces `rows` name; `null` is all of them. */
export function tilesOf(controller: SpacesController, nodes: readonly OverviewNode[], rows: readonly OverviewRow[] | null): Tile[] {
  const spaces = controller.getSnapshot().spaces
  return nodes.flatMap((space) =>
    space.children.flatMap((node) => {
      const from = rows ? rows.findIndex((row) => row.id === node.id) : 0
      const workspace = spaces.find((entry) => entry.id === node.spaceId)?.workspaces.find((entry) => entry.id === node.workspaceId)
      if (from < 0 || !workspace) return []
      const windows = node.children.filter((child) => child.target)
      const places = windowPlaces(
        controller.runtime(workspace),
        windows.map((window) => ({ key: window.target!, title: window.title, detail: window.detail, hidden: window.hidden ?? false })),
      )
      const drawn = new Set(windows.filter((window) => places.some((place) => place.key === window.target)).map((window) => window.id))
      const own = rows
        ? rows.filter((row) => row.workspaceId === node.workspaceId && row.id !== node.id)
        : node.children.flatMap((child) => (child.target ? [child, ...child.children] : child.children)).map((child) => ({ ...child, depth: 0, matched: true }))
      const held = new Set(windows.filter((window) => drawn.has(window.id)).flatMap((window) => window.children.map((tab) => tab.id)))
      return [
        {
          id: node.workspaceId!,
          node,
          heading: tileHeading(space.title, node.name ?? '', space.children.length, nodes.length),
          from,
          rows: own,
          places,
          listed: own.filter((row) => !drawn.has(row.id) && !held.has(row.id)),
        },
      ]
    }),
  )
}

export function tileColumns(count: number, room: number): number {
  return Math.max(1, Math.min(overviewColumns(count), Math.floor((room + GAP) / (MIN_TILE + GAP))))
}
/** The width of a tile, and of the grid: no wider than its tiles, and a column for the scroll bar where it scrolls. */
export function tileWidths(columns: number, room: number, scrolls: boolean): { tile: number; total: number } {
  const bar = scrolls ? 1 : 0
  const tile = Math.min(MAX_TILE, Math.floor((room - bar - GAP * (columns - 1)) / columns))
  return { tile, total: tile * columns + GAP * (columns - 1) + bar }
}
const linesOf = (tiles: readonly Tile[], columns: number) =>
  Array.from({ length: Math.ceil(tiles.length / columns) }, (_, at) => tiles.slice(at * columns, (at + 1) * columns))
/** A line of workspaces with nothing open needs only their names. */
const lineHeight = (line: readonly Tile[], tile: number) => (line.some((entry) => entry.node.children.length) ? tile : EMPTY)
/** Maps keep a screen's proportions, or less where that lets more rows of tiles show at once. */
export function tileHeights(tiles: readonly Tile[], columns: number, width: number, room: number): { tile: number; total: number; scrolls: boolean } {
  const lines = linesOf(tiles, columns)
  const full = Math.max(1, lines.filter((line) => lineHeight(line, 0) === 0).length)
  const listed = Math.min(LISTED, Math.max(0, ...tiles.map((tile) => tile.listed.length)))
  const asked = Math.max(0, ...tiles.map((tile) => Math.min(LISTED, tile.listed.filter((row) => askedOf(row, width)).length)))
  const best = FRAME + listed + asked + Math.max(SMALLEST_MAP + 1, Math.min(14, Math.round(width * 0.24)))
  const share = Math.floor((room - (lines.length - full) * EMPTY) / full)
  // What was asked is worth scrolling for, as long as a tile still fits on the screen.
  const least = FRAME + listed + SMALLEST_MAP
  const tile = Math.max(least + asked <= room ? least + asked : least, Math.min(best, share))
  const total = lines.reduce((sum, line) => sum + lineHeight(line, tile), 0)
  return { tile, total, scrolls: total > room }
}

/** What a listed session was first asked, for the line under its title. */
const askedOf = (row: OverviewNode, width: number) => firstAsked(row.session?.firstPrompt, row.title, width - 18)

type Press = (row: OverviewNode, event: MouseEvent) => void
const markColor = (mark: string, theme: TuiThemePalette) => (mark === '!' ? theme.red : mark === '?' ? theme.amber : theme.green)

function Line({
  id,
  theme,
  width,
  on,
  marked,
  mark,
  title,
  about = '',
  color,
  background,
  onMouseDown,
}: {
  id?: string
  theme: TuiThemePalette
  width: number
  on: boolean
  marked: boolean
  mark?: string
  title: string
  about?: string
  color: string
  background?: string
  onMouseDown?: (event: MouseEvent) => void
}) {
  const sign = marked ? '✓ ' : mark ? `${mark} ` : ''
  // What it is goes at the end of the line, where the title leaves room.
  const note = about && textWidth(title) + sign.length + about.length + 4 <= width ? about : ''
  return (
    <box
      id={id}
      height={1}
      width={width}
      flexShrink={0}
      flexDirection="row"
      paddingX={1}
      backgroundColor={on ? theme.cyan : background}
      onMouseDown={onMouseDown}
    >
      {sign ? (
        <text fg={on ? theme.bg : marked ? theme.amber : markColor(mark!, theme)} wrapMode="none" selectable={false}>
          {sign}
        </text>
      ) : null}
      <text fg={on ? theme.bg : color} attributes={on ? TextAttributes.BOLD : TextAttributes.NONE} wrapMode="none" selectable={false}>
        {fitText(title, width - 2 - sign.length - note.length)}
      </text>
      {note ? (
        <text fg={on ? theme.bg : sidebarQuietColor(theme)} wrapMode="none" selectable={false}>
          {note}
        </text>
      ) : null}
    </box>
  )
}
/** The mark has a place of its own on a line, so it is taken off the title. */
const plainTitle = (node: OverviewNode) => (node.badge && node.title.startsWith(`${node.badge} `) ? node.title.slice(node.badge.length + 1) : node.title)

const WorkspaceTile = memo(function WorkspaceTile({
  theme,
  tile,
  width,
  height,
  chosen,
  marked,
  onPress,
}: {
  theme: TuiThemePalette
  tile: Tile
  width: number
  height: number
  /** The row chosen, when it is in this workspace. */
  chosen?: OverviewNode
  marked: ReadonlySet<string>
  onPress: Press
}) {
  const { node, listed } = tile
  const quiet = sidebarQuietColor(theme)
  const inner = width - 4
  const stacked = tile.places.some((place) => (place.right - place.left) * inner < READABLE)
  const places = stacked
    ? stackedPlaces(tile.places, (key) => 2 + Math.min(2, node.children.find((child) => child.target === key)?.children.length ?? 0))
    : tile.places
  const listLines = Math.min(LISTED, listed.length)
  // The windows keep their room; what the others were asked is shown where there is more.
  const asked = Math.min(LISTED, listed.filter((row) => askedOf(row, inner)).length)
  const previews = height - FRAME - listLines - asked >= SMALLEST_MAP
  const listHeight = listLines + (previews ? asked : 0)
  const mapHeight = height - FRAME - listHeight
  const lines = listed.flatMap((row) => {
    const question = previews ? askedOf(row, inner) : ''
    return [{ row, question: '' }, ...(question ? [{ row, question }] : [])]
  })
  const matched = new Set(tile.rows.map((row) => row.id))
  const line = (row: OverviewNode, lineWidth: number, extra: Partial<Parameters<typeof Line>[0]> = {}): ReactNode => (
    <Line
      key={row.id}
      id={`overview-node:${row.id}`}
      theme={theme}
      width={lineWidth}
      on={row.id === chosen?.id}
      marked={marked.has(overviewSelectionKey(row))}
      mark={row.badge}
      title={plainTitle(row)}
      color={row.hidden || row.shelved || !matched.has(row.id) ? quiet : theme.text}
      onMouseDown={(event) => onPress(row, event)}
      {...extra}
    />
  )
  const mark = node.title.slice(0, Math.max(0, node.title.length - (node.name?.length ?? 0))).trim()
  const state = node.current ? 'here' : mark === '?' ? 'needs you' : mark === '●' ? 'new reply' : ''
  const { heading } = tile
  const space = fitText(heading.space ?? '', Math.max(4, Math.floor((inner - state.length - 2) * (heading.name ? 0.6 : 1)))).trimEnd()
  const name = fitText(heading.name ?? '', Math.max(3, inner - (space ? textWidth(space) + 3 : 0) - state.length - 2)).trimEnd()
  return (
    <box
      id={`overview-node:${node.id}`}
      width={width}
      height={height}
      flexShrink={0}
      flexDirection="column"
      overflow="hidden"
      paddingX={1}
      border
      borderStyle={chosen ? 'heavy' : 'rounded'}
      borderColor={chosen ? theme.cyan : mark === '?' ? theme.amber : (mixHexColor(theme.text, theme.surface, 0.25) ?? theme.border)}
      onMouseDown={(event) => onPress(node, event)}
    >
      <box height={1} flexShrink={0} flexDirection="row">
        {space ? (
          <text fg={name ? theme.muted : theme.text} attributes={name ? TextAttributes.NONE : TextAttributes.BOLD} wrapMode="none" selectable={false}>
            {space}
          </text>
        ) : null}
        {name ? (
          <>
            {space ? (
              <text fg={quiet} wrapMode="none" selectable={false}>
                {' / '}
              </text>
            ) : null}
            <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none" selectable={false}>
              {name}
            </text>
          </>
        ) : null}
        <box flexGrow={1} />
        <text fg={node.current ? theme.cyan : markColor(mark, theme)} wrapMode="none" selectable={false}>
          {state}
        </text>
      </box>
      <box id={`overview-map:${tile.id}`} width={inner} height={mapHeight} flexShrink={0}>
        {places.length === 0 ? (
          <box width={inner} height={mapHeight} alignItems="center" justifyContent="center">
            <text fg={quiet} wrapMode="none" selectable={false}>
              {listed.length ? 'No window on the screen' : node.onWeb ? `Nothing open here · ${node.onWeb} on the web` : 'Nothing open'}
            </text>
          </box>
        ) : null}
        {places.map((place) => {
          const window = node.children.find((child) => child.target === place.key)
          if (!window) return null
          // Both edges are rounded, so neighbours meet; a column and a line are left between them.
          const left = Math.round(place.left * inner)
          const top = Math.round(place.top * mapHeight)
          const wide = Math.max(6, Math.round(place.right * inner) - left - (place.right < 0.99 ? 1 : 0))
          const tall = Math.max(1, Math.round(place.bottom * mapHeight) - top - (place.bottom < 0.99 && !stacked ? 1 : 0))
          const inside = chosen?.id === window.id || window.children.some((tab) => tab.id === chosen?.id)
          const tabs = window.children
          const about = [windowAbout(window), tabs.length ? `${tabs.length + 1} tabs` : ''].filter(Boolean).join(' · ')
          // Stacked, who runs it goes at the end of its title's line.
          const own = about && !stacked && tall > 1 + tabs.length
          const room = tall - 1 - (own ? 1 : 0)
          // The rest of a long list of tabs is scrolled to, so what the one in front was asked keeps some lines.
          const tabRoom = Math.min(tabs.length, room >= 6 ? room - 3 : room)
          const spare = room - tabRoom
          const question = firstAsked(window.session?.firstPrompt, window.title, wide - 2 - (stacked ? about.length + 2 : 0))
          return (
            <box
              key={place.key}
              position="absolute"
              left={left}
              top={top}
              width={wide}
              height={tall}
              flexDirection="column"
              overflow="hidden"
              backgroundColor={inside ? theme.surface3 : theme.surface2}
              onMouseDown={(event) => onPress(window, event)}
            >
              {line(window, wide, { background: inside ? theme.border : theme.surface3, about: stacked ? about : '' })}
              {own ? (
                <text fg={quiet} height={1} flexShrink={0} wrapMode="none" selectable={false}>
                  {` ${fitText(about, wide - 1)}`}
                </text>
              ) : null}
              {question && spare > (stacked ? 0 : 1) ? (
                <box height={stacked ? spare : spare - 1} flexShrink={0} marginTop={stacked ? 0 : 1} paddingX={1} overflow="hidden">
                  <text fg={theme.muted} wrapMode="word" selectable={false}>
                    {question}
                  </text>
                </box>
              ) : null}
              {tabRoom > 0 ? (
                <ScrollRows
                  id={`overview-tabs:${window.id}`}
                  theme={theme}
                  count={tabs.length}
                  index={tabs.findIndex((tab) => tab.id === chosen?.id)}
                  room={tabRoom}
                  height={tabRoom}
                  renderRow={(at, taken) => line(tabs[at]!, wide - taken, { about: 'tab' })}
                />
              ) : null}
            </box>
          )
        })}
      </box>
      {lines.length ? (
        <ScrollRows
          id={`overview-listed:${tile.id}`}
          theme={theme}
          count={lines.length}
          index={lines.findIndex(({ row }) => row.id === chosen?.id)}
          room={listHeight}
          height={listHeight}
          renderRow={(at, taken) => {
            const { row, question } = lines[at]!
            if (!question)
              return line(row, inner - taken, { about: row.shelved ? 'shelved' : [windowAbout(row), row.hidden ? 'hidden' : ''].filter(Boolean).join(' · ') })
            return (
              <text
                key={`${row.id}:asked`}
                fg={quiet}
                height={1}
                flexShrink={0}
                wrapMode="none"
                selectable={false}
                onMouseDown={(event) => onPress(row, event)}
              >
                {` ${fitText(question, inner - taken - 2)}`}
              </text>
            )
          }}
        />
      ) : null}
    </box>
  )
})

/** Every workspace drawn small: its windows where they are, and those not on the screen in a list below. */
export function WorkspaceTiles({
  theme,
  tiles,
  columns,
  width,
  height,
  chosen,
  marked,
  onPress,
}: {
  theme: TuiThemePalette
  tiles: readonly Tile[]
  columns: number
  /** Of one tile, as is `height`. */
  width: number
  height: number
  chosen?: OverviewNode
  marked: ReadonlySet<string>
  onPress: Press
}) {
  const scroll = useRef<ScrollBoxRenderable | null>(null)
  useEffect(() => {
    if (!chosen) return
    // Its size is known once this has been laid out.
    const timer = setTimeout(() => scroll.current?.scrollChildIntoView(`overview-node:workspace:${chosen.workspaceId}`), 0)
    return () => clearTimeout(timer)
  }, [chosen?.workspaceId, tiles, columns, height])
  return (
    <scrollbox id="overview-list" ref={scroll} flexGrow={1} flexShrink={1} flexBasis={0} scrollY>
      {linesOf(tiles, columns).map((line) => (
        <box key={line[0]!.id} height={lineHeight(line, height)} flexShrink={0} flexDirection="row" gap={GAP}>
          {line.map((tile) => (
            <WorkspaceTile
              key={tile.id}
              theme={theme}
              tile={tile}
              width={width}
              height={lineHeight(line, height)}
              chosen={tile.id === chosen?.workspaceId ? chosen : undefined}
              marked={marked}
              onPress={onPress}
            />
          ))}
        </box>
      ))}
    </scrollbox>
  )
}
