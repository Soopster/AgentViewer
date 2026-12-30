/** @jsxImportSource @opentui/react */
import { useEffect, useRef } from 'react'
import { TextAttributes, type ScrollBoxRenderable } from '@opentui/core'
import type { TuiThemePalette } from '../theme'
import { cardLines } from '../../lib/spaces/cards'
import { fitPath, type SpacesRow } from '../../lib/spaces/list'
import { sidebarQuietColor } from './app/SidebarChrome'
import type { Space } from './spacesStore'
import { fitText } from './textLayout'
import type { OverviewWindow } from './workspaceOverviewData'

const GAP = 2
/** Windows a card names before it says how many more there are. */
const SHOWN = 4
const MIN_CARD = 30
const MAX_CARD = 44

export type CardContents = ReadonlyMap<string, OverviewWindow[]>
type Rows = readonly SpacesRow<Space>[]

/** As many columns as the fullest space can use and the room allows. */
export function cardColumns(rows: Rows, room: number): number {
  const most = Math.max(2, ...rows.map((row) => row.space.workspaces.length))
  return Math.max(1, Math.min(3, most, Math.floor((room + GAP) / (MIN_CARD + GAP))))
}
export const cardsWidth = (columns: number, room: number) => Math.min(room, columns * MAX_CARD + (columns - 1) * GAP)

const linesOf = (rows: Rows, columns: number, contents: CardContents) =>
  cardLines(rows, columns).map((line, position) => {
    const heading = !rows[line[0]!]!.workspace
    const tallest = Math.max(1, ...line.map((at) => Math.min(SHOWN, contents.get(rows[at]!.id)?.length ?? 0)))
    // A space starts after a blank line.
    return { line, heading, height: heading ? (position ? 2 : 1) : tallest + 2 }
  })
export const cardsHeight = (rows: Rows, columns: number, contents: CardContents) =>
  linesOf(rows, columns, contents).reduce((total, { height }) => total + height, 0)

export function WorkspaceCards({
  id,
  theme,
  rows,
  columns,
  width,
  index,
  contents,
  labels,
  activeSpaceId,
  activeWorkspaceId,
  badgeOf,
  onPick,
  onNew,
}: {
  id: string
  theme: TuiThemePalette
  rows: Rows
  columns: number
  width: number
  index: number
  contents: CardContents
  labels: ReadonlyMap<string, string>
  activeSpaceId?: string
  activeWorkspaceId?: string
  badgeOf: (workspace: Space['workspaces'][number]) => { mark: string; color: string }
  onPick: (row: SpacesRow<Space>) => void
  onNew: (spaceId: string) => void
}) {
  const scroll = useRef<ScrollBoxRenderable | null>(null)
  const selected = rows[index]
  const quiet = sidebarQuietColor(theme)
  // One column stays free for the scroll bar.
  const cardWidth = Math.floor((width - 1 - GAP * (columns - 1)) / columns)
  useEffect(() => {
    if (!selected) return
    // Its size is known once this has been laid out.
    const timer = setTimeout(() => scroll.current?.scrollChildIntoView(`spaces-manager:row:${selected.id}`), 0)
    return () => clearTimeout(timer)
  }, [selected?.id, rows, columns])
  return (
    <scrollbox id={id} ref={scroll} flexGrow={1} flexShrink={1} flexBasis={0} scrollY>
      {linesOf(rows, columns, contents).map(({ line, heading, height }, position) => {
        const row = rows[line[0]!]!
        if (heading) {
          const { space } = row
          const on = line[0] === index
          const name = fitText(labels.get(space.id) ?? space.name, Math.floor(width * 0.5)).trimEnd()
          const pathWidth = Math.max(0, width - name.length - 11)
          return (
            <box
              key={row.id}
              id={`spaces-manager:row:${row.id}`}
              height={height}
              flexShrink={0}
              paddingTop={position ? 1 : 0}
              flexDirection="row"
              onMouseDown={(event) => {
                if (event.button !== 0) return
                event.stopPropagation()
                onPick(row)
              }}
            >
              <text
                fg={space.id === activeSpaceId || on ? theme.cyan : theme.text}
                bg={on ? theme.surface3 : undefined}
                attributes={TextAttributes.BOLD}
                wrapMode="none"
                selectable={false}
              >
                {name}
              </text>
              <text fg={quiet} flexGrow={1} wrapMode="none" selectable={false}>{`  ${fitPath(space.cwd, pathWidth)}`}</text>
              <box
                id={`spaces-manager:new-in:${space.id}`}
                width={7}
                flexShrink={0}
                onMouseDown={(event) => {
                  if (event.button !== 0) return
                  event.stopPropagation()
                  onNew(space.id)
                }}
              >
                <text fg={theme.cyan} wrapMode="none" selectable={false}>
                  {'+ New'}
                </text>
              </box>
            </box>
          )
        }
        return (
          <box key={row.id} height={height} flexShrink={0} flexDirection="row" gap={GAP}>
            {line.map((at) => {
              const card = rows[at]!
              const workspace = card.workspace!
              const on = at === index
              const here = workspace.id === activeWorkspaceId
              const { mark, color } = badgeOf(workspace)
              const windows = contents.get(workspace.id) ?? []
              // The last line says how many more there are, where there are more than fit.
              const shown = windows.slice(0, windows.length > SHOWN ? SHOWN - 1 : SHOWN)
              const inner = cardWidth - 4
              return (
                <box
                  key={workspace.id}
                  id={`spaces-manager:row:${workspace.id}`}
                  width={cardWidth}
                  height={height}
                  flexShrink={0}
                  flexDirection="column"
                  overflow="hidden"
                  paddingX={1}
                  border
                  borderStyle={on ? 'heavy' : 'rounded'}
                  borderColor={on ? theme.cyan : here ? theme.muted : theme.border2}
                  backgroundColor={on ? theme.surface2 : undefined}
                  title={` ${fitText(workspace.name, Math.max(4, cardWidth - (here ? 14 : 8))).trimEnd()}${here ? ' · here' : ''} `}
                  onMouseDown={(event) => {
                    if (event.button !== 0) return
                    event.stopPropagation()
                    onPick(card)
                  }}
                >
                  {windows.length === 0 ? (
                    <text fg={quiet} wrapMode="none" selectable={false}>
                      Nothing open
                    </text>
                  ) : null}
                  {shown.map((window) => (
                    <text key={window.key} fg={window.hidden ? theme.muted : theme.text} height={1} wrapMode="none" selectable={false}>
                      {fitText(`${window.badge ?? '·'} ${window.title}`, inner)}
                    </text>
                  ))}
                  {windows.length > shown.length ? (
                    <text fg={quiet} height={1} wrapMode="none" selectable={false}>{`  +${windows.length - shown.length} more`}</text>
                  ) : null}
                  {mark ? (
                    <text position="absolute" right={1} top={0} fg={color} bg={on ? theme.surface2 : theme.surface} wrapMode="none" selectable={false}>
                      {mark}
                    </text>
                  ) : null}
                </box>
              )
            })}
          </box>
        )
      })}
    </scrollbox>
  )
}
