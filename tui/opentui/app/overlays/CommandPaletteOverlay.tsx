/** @jsxImportSource @opentui/react */
import { actionPointer } from '../../pointer'
import { SpanText } from '../../SpanText'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { BoxRenderable } from '@opentui/core'
import { registerTabPaintOccluder } from '../../SessionTabConnection'
import type { PaletteCommand } from '../types'
import type { TuiThemePalette } from '../../../theme'
import { fitText } from '../../textLayout'
import { useCellValue } from '../../cell'
import { commandPaletteRows, filterPaletteCommands, type CommandPaletteCell } from '../commandPaletteState'
import { clamp } from '../util'
import { renderInlineTextSegments } from '../inlineText'
import { MODAL_CONTENT_Z_INDEX } from '../../layers'
import { ListScrollbar } from './ListScrollbar'
import { useTuiPopupIconSet } from '../../iconContext'
import { tuiIcon } from '../../icons'

/** What the palette asks the root to do from the mouse. Stable callbacks. */
export type CommandPaletteMouse = {
  readonly toggleGuide: () => void
  readonly select: (index: number) => void
  readonly run: (commandId: string) => void
  readonly close: () => void
}

type MouseLike = { button?: number; stopPropagation?: () => void; scroll?: { direction?: string } }
const WHEEL_ROWS = 3

type CommandPaletteProps = {
  commandPaletteOpen: boolean
  width: number
  height: number
  palette: CommandPaletteCell
  commands: PaletteCommand[]
  top: 2 | 4
  theme: TuiThemePalette
  mouse?: CommandPaletteMouse
}

export const CommandPaletteOverlay = memo(function CommandPaletteOverlay({ commandPaletteOpen, ...props }: CommandPaletteProps) {
  return commandPaletteOpen ? <CommandPalette {...props} /> : null
})

function CommandPalette({ width, height, palette, commands, top: commandPaletteTopOffset, theme, mouse }: Omit<CommandPaletteProps, 'commandPaletteOpen'>) {
  const { query: commandPaletteQuery, index: commandPaletteIndex, guide } = useCellValue(palette)
  commands = guide?.commands ?? commands
  const filteredCommands = useMemo(() => filterPaletteCommands(commands, commandPaletteQuery), [commands, commandPaletteQuery])
  const paletteDisplayRows = useMemo(() => commandPaletteRows(filteredCommands, commandPaletteQuery), [filteredCommands, commandPaletteQuery])
  const commandPaletteBodyRows = Math.max(1, Math.min(paletteDisplayRows.length || 1, height - commandPaletteTopOffset - 7))
  // The wheel scrolls the list without moving the selection; moving the
  // selection (keys, hover, a new query) puts the window back on it.
  // A selection made by hovering is already on screen, so it never moves the
  // window (the wheel moves rows under a still pointer, which hovers them).
  const [wheelStart, setWheelStart] = useState<number | null>(null)
  const icons = useTuiPopupIconSet()
  // The tab strip's connector is painted after the frame; without this it draws
  // through the panel's top rows wherever the panel sits over the strip.
  const panelRef = useRef<BoxRenderable | null>(null)
  useLayoutEffect(
    () =>
      registerTabPaintOccluder(() => {
        const box = panelRef.current
        return box && !box.isDestroyed ? { x: box.x, y: box.y, width: box.width, height: box.height } : null
      }),
    [],
  )
  const hoveredIndex = useRef<number | null>(null)
  useEffect(() => {
    if (hoveredIndex.current === commandPaletteIndex) return
    setWheelStart(null)
  }, [commandPaletteIndex])
  useEffect(() => {
    hoveredIndex.current = null
    setWheelStart(null)
  }, [commandPaletteQuery, guide])

  const paletteW = Math.max(1, Math.min(width - (width < 60 ? 4 : 8), 76))
  const shortcutW = Math.max(
    8,
    Math.min(
      Math.max(8, Math.min(18, paletteW - 18)),
      filteredCommands.reduce((longest, command) => Math.max(longest, command.key.length), 0),
    ),
  )
  const labelW = Math.max(12, paletteW - shortcutW - 5)
  // Keep the absolute overlay bounded with a deterministic row window.
  // Stable slot keys avoid stale terminal cells as the window moves.
  const selectedRowIndex = paletteDisplayRows.findIndex((row) => row.kind === 'cmd' && row.cmdIndex === commandPaletteIndex)
  const maxStart = Math.max(0, paletteDisplayRows.length - commandPaletteBodyRows)
  const followStart = clamp((selectedRowIndex === -1 ? 0 : selectedRowIndex) - Math.floor(commandPaletteBodyRows / 2), 0, maxStart)
  const startIdx = clamp(wheelStart ?? followStart, 0, maxStart)
  const visibleRows = paletteDisplayRows.slice(startIdx, startIdx + commandPaletteBodyRows)
  // Inside the border and the padding, beside the scrollbar when there is one.
  const rowW = paletteW - 4 - (paletteDisplayRows.length > visibleRows.length ? 1 : 0)
  const hiddenAbove = startIdx
  const hiddenBelow = Math.max(0, paletteDisplayRows.length - (startIdx + commandPaletteBodyRows))
  const scrollBy = (delta: number) => setWheelStart(clamp(startIdx + delta, 0, maxStart))
  const positionHint = filteredCommands.length > 0 ? `  ${Math.min(commandPaletteIndex + 1, filteredCommands.length)}/${filteredCommands.length}` : ''
  const left = Math.max(Math.floor((width - paletteW) / 2), 2)
  return (
    <>
      {mouse ? (
        // A press anywhere outside the palette closes it, as Esc does.
        <box
          position="absolute"
          top={0}
          left={0}
          width={width}
          height={height}
          zIndex={MODAL_CONTENT_Z_INDEX + 1}
          onMouseDown={(event: MouseLike) => {
            event.stopPropagation?.()
            mouse.close()
          }}
        />
      ) : null}
      <box
        id="command-palette"
        ref={panelRef}
        position="absolute"
        top={commandPaletteTopOffset}
        left={left}
        width={paletteW}
        border
        borderStyle="single"
        borderColor={theme.border2}
        backgroundColor={theme.surface}
        zIndex={MODAL_CONTENT_Z_INDEX + 2}
        flexDirection="column"
        onMouseDown={(event: MouseLike) => event.stopPropagation?.()}
        onMouseScroll={(event: MouseLike) => {
          event.stopPropagation?.()
          scrollBy(event.scroll?.direction === 'up' ? -WHEEL_ROWS : WHEEL_ROWS)
        }}
      >
        <box paddingX={1} flexDirection="column" paddingBottom={1} backgroundColor={theme.surface2}>
          <box
            id="command-palette-scope"
            height={1}
            onMouse={actionPointer}
            onMouseDown={(event) => {
              event.stopPropagation()
              if (event.button === 0) mouse?.toggleGuide()
            }}
          >
            <text fg={theme.cyan} wrapMode="none">
              {guide ? guide.title + ' keys · Tab All' : 'All · Tab Shortcuts here'}
            </text>
          </box>
          <SpanText wrapMode="none" selectable={false}>
            {renderInlineTextSegments(
              [
                { text: `${tuiIcon(icons, 'index-search', '>')} `, fg: theme.dim },
                { text: commandPaletteQuery || 'type to filter', fg: commandPaletteQuery ? theme.text : theme.dim },
                { text: '█', fg: theme.cyan },
                { text: '  ↑↓ · ⌃J/K · wheel · ⏎ or click run · esc', fg: theme.dim },
                { text: positionHint, fg: theme.muted },
              ],
              paletteW - 4,
              theme.dim,
            )}
          </SpanText>
        </box>
        {hiddenAbove > 0 ? (
          <box
            id="command-palette-more-above"
            paddingX={1}
            onMouseDown={(event: MouseLike) => {
              event.stopPropagation?.()
              if ((event.button ?? 0) === 0) scrollBy(-commandPaletteBodyRows)
            }}
          >
            <text fg={theme.dim} wrapMode="none" selectable={false}>{`▲ ${hiddenAbove} more`}</text>
          </box>
        ) : null}
        <box flexDirection="row">
          <box flexGrow={1} flexDirection="column">
            {filteredCommands.length === 0 ? (
              <box paddingX={1}>
                <text fg={theme.dim}>no matches</text>
              </box>
            ) : (
              visibleRows.map((row, i) => {
                if (row.kind === 'header') {
                  return (
                    <box key={`palette-row:${i}`} paddingX={1} backgroundColor={theme.surface2}>
                      <text fg={theme.cyan} wrapMode="none" selectable={false}>{`┄ ${row.label.toUpperCase()}`}</text>
                    </box>
                  )
                }
                const isSelected = row.cmdIndex === commandPaletteIndex
                const label = fitText(row.cmd.label, labelW - 1),
                  key = fitText(row.cmd.key, shortcutW)
                return (
                  <box
                    key={`palette-row:${i}`}
                    id={`command-palette-row:${row.cmd.id}`}
                    paddingX={1}
                    backgroundColor={isSelected ? theme.surface3 : theme.surface}
                    onMouseOver={() => {
                      if (!isSelected) {
                        hoveredIndex.current = row.cmdIndex
                        mouse?.select(row.cmdIndex)
                      }
                    }}
                    onMouseDown={(event: MouseLike) => {
                      event.stopPropagation?.()
                      if ((event.button ?? 0) !== 0) return
                      hoveredIndex.current = row.cmdIndex
                      mouse?.select(row.cmdIndex)
                      mouse?.run(row.cmd.id)
                    }}
                  >
                    {/* One text for the row: there are as many as the terminal is tall, and each element is native memory. */}
                    <SpanText fg={isSelected ? theme.text : theme.muted} wrapMode="none" selectable={false}>
                      <span fg={theme.cyan}>{isSelected ? tuiIcon(icons, 'prompt', '▎') : ' '}</span>
                      {label}
                      {' '.repeat(Math.max(0, rowW - 1 - (labelW - 1) - shortcutW))}
                      <span fg={isSelected ? theme.cyan : theme.dim}>{key}</span>
                    </SpanText>
                  </box>
                )
              })
            )}
          </box>
          <ListScrollbar
            id="command-palette-scrollbar"
            total={paletteDisplayRows.length}
            rows={visibleRows.length}
            start={startIdx}
            theme={theme}
            onJump={setWheelStart}
          />
        </box>
        {hiddenBelow > 0 ? (
          <box
            id="command-palette-more-below"
            paddingX={1}
            onMouseDown={(event: MouseLike) => {
              event.stopPropagation?.()
              if ((event.button ?? 0) === 0) scrollBy(commandPaletteBodyRows)
            }}
          >
            <text fg={theme.dim} wrapMode="none" selectable={false}>{`▼ ${hiddenBelow} more`}</text>
          </box>
        ) : null}
      </box>
    </>
  )
}
