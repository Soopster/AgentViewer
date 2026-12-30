/** @jsxImportSource @opentui/react */
import { SpanText } from './SpanText'
import { useTuiPopupTitle } from './iconContext'
// The window layout menu: macOS's "Move & Resize / Fill & Arrange", for the
// focused pane and its neighbours, plus the layouts saved for this project. Each
// arrangement is a small picture of the layout it makes; everything is
// clickable, lit under the pointer, and reachable by arrows and Enter.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { TuiThemePalette } from '../theme'
import { MODAL_CONTENT_Z_INDEX } from './layers'
import { WindowButton } from './WindowButton'
import { fitText } from './textLayout'
import { KeyHints } from './mouseKeys'

export type WindowLayoutAction =
  'reader-left' | 'reader-right' | 'reader-top' | 'reader-bottom' | 'fill' | 'two' | 'main-stack' | 'grid' | 'grid-six' | 'fullscreen'

type Choice = { action: WindowLayoutAction; label: string; short: string; icon: [string, string] }

// Icon cells: `r` the focused pane, `p` another pane, `·` free space.
export const WINDOW_LAYOUT_SECTIONS: ReadonlyArray<{ title: string; choices: Choice[] }> = [
  {
    title: 'Move the focused pane to an edge',
    choices: [
      { action: 'reader-left', label: 'Focused pane on the left', short: 'Left', icon: ['rrr··', 'rrr··'] },
      { action: 'reader-right', label: 'Focused pane on the right', short: 'Right', icon: ['··rrr', '··rrr'] },
      { action: 'reader-top', label: 'Focused pane on top', short: 'Top', icon: ['rrrrr', '·····'] },
      { action: 'reader-bottom', label: 'Focused pane below', short: 'Bottom', icon: ['·····', 'rrrrr'] },
    ],
  },
  {
    title: 'Arrange windows (⌃B space cycles)',
    choices: [
      { action: 'fill', label: 'Zoom focused pane', short: 'Zoom', icon: ['rrrrr', 'rrrrr'] },
      { action: 'two', label: 'Two panes', short: 'Two', icon: ['rr pp', 'rr pp'] },
      { action: 'main-stack', label: 'Focused pane and a stack', short: 'Stack', icon: ['rrr p', 'rrr p'] },
      { action: 'grid', label: 'Grid of four', short: 'Grid 4', icon: ['rr pp', 'pp pp'] },
      { action: 'grid-six', label: 'Grid of six', short: 'Grid 6', icon: ['r p p', 'p p p'] },
    ],
  },
]

export type SavedLayoutRow = { id: string; name: string; detail: string }

type Target =
  { kind: 'icon'; section: number; column: number; action: WindowLayoutAction } | { kind: 'fullscreen' } | { kind: 'saved'; id: string } | { kind: 'save' }

const PER_ROW = Math.max(...WINDOW_LAYOUT_SECTIONS.map((section) => section.choices.length))
const ICON_WIDTH = 9
const MENU_WIDTH = PER_ROW * (ICON_WIDTH + 2) + 4
const ICON_HEIGHT = 5
const MAX_SAVED_ROWS = 4
const ICONS: Array<Extract<Target, { kind: 'icon' }>> = WINDOW_LAYOUT_SECTIONS.flatMap((section, sectionIndex) =>
  section.choices.map((choice, column) => ({ kind: 'icon' as const, section: sectionIndex, column, action: choice.action })),
)

type Key = { name: string; ctrl: boolean; shift: boolean; sequence: string }

export function WindowLayoutPicker({
  theme,
  width,
  height,
  current,
  fullscreen,
  saved = [],
  onPick,
  onRestore,
  onSave,
  onDelete,
  onRename,
  onUpdate,
  onPreview,
  previewLines = [],
  previewDetail,
  onClose,
  onKeyHandlerReady,
}: {
  theme: TuiThemePalette
  width: number
  height: number
  /** The choice the current layout matches, lit like the active button in the macOS menu. */
  current: WindowLayoutAction | null
  fullscreen: boolean
  /** Layouts saved for this project, newest first. */
  saved?: SavedLayoutRow[]
  onPick: (action: WindowLayoutAction) => void
  onRestore?: (id: string) => void
  onSave?: (name?: string) => void
  onDelete?: (id: string) => void
  onRename?: (id: string, name: string) => void
  onUpdate?: (id: string) => void
  onPreview?: (target: string | null) => void
  previewLines?: string[]
  previewDetail?: string
  onClose: () => void
  onKeyHandlerReady: (handler: (key: Key) => boolean) => void
}) {
  const targets = useMemo<Target[]>(
    () => [...ICONS, { kind: 'fullscreen' }, ...saved.map((row): Target => ({ kind: 'saved', id: row.id })), ...(onSave ? [{ kind: 'save' } as Target] : [])],
    [onSave, saved],
  )
  const title = useTuiPopupTitle('Window layout', 'layout')
  const [cursor, setCursor] = useState(() =>
    Math.max(
      0,
      ICONS.findIndex((icon) => icon.action === current),
    ),
  )
  // Nothing is previewed on open unless the current layout is known: an auto-selected first icon read as a choice already made.
  const [touched, setTouched] = useState(current !== null)
  const move = useCallback((index: number) => {
    setTouched(true)
    setCursor(index)
  }, [])
  const columnRef = useRef(0)
  const at = Math.min(cursor, targets.length - 1)
  const target = targets[at]
  const [editing, setEditing] = useState<{ id: string | null; draft: string } | null>(null)
  // A saved layout is work the user named; one stray key must not delete it. The first x (or ×) arms it, the second deletes.
  const [armedDelete, setArmedDelete] = useState<string | null>(null)
  const requestDelete = useCallback(
    (id: string) => {
      if (armedDelete === id) {
        setArmedDelete(null)
        onDelete?.(id)
      } else setArmedDelete(id)
    },
    [armedDelete, onDelete],
  )
  const previewKey = !touched
    ? null
    : target?.kind === 'icon'
      ? `action:${target.action}`
      : target?.kind === 'saved'
        ? `saved:${target.id}`
        : target?.kind === 'fullscreen'
          ? 'action:fullscreen'
          : null
  useEffect(() => {
    onPreview?.(previewKey)
  }, [onPreview, previewKey])
  const rename = (id: string) => {
    move(
      ICONS.length +
        1 +
        Math.max(
          0,
          saved.findIndex((row) => row.id === id),
        ),
    )
    setEditing({ id, draft: saved.find((row) => row.id === id)?.name ?? '' })
  }

  const activate = useCallback(
    (entry: Target | undefined) => {
      if (!entry) return
      if (entry.kind === 'icon') onPick(entry.action)
      else if (entry.kind === 'fullscreen') onPick('fullscreen')
      else if (entry.kind === 'saved') onRestore?.(entry.id)
      else onSave?.()
    },
    [onPick, onRestore, onSave],
  )

  const handleKey = useCallback(
    (key: Key) => {
      if (editing) {
        if (key.name === 'escape') {
          setEditing(null)
          return true
        }
        if (key.name === 'return') {
          if (!editing.draft.trim()) return true
          if (editing.id) onRename?.(editing.id, editing.draft)
          else onSave?.(editing.draft)
          setEditing(null)
          return true
        }
        return false // the focused input owns typing, selection, navigation and paste
      }
      if (armedDelete && key.name === 'escape') {
        setArmedDelete(null)
        return true
      }
      if (key.name === 'escape' || key.sequence === 'q') {
        onClose()
        return true
      }
      const current = targets[at]
      if (armedDelete && !((key.sequence === 'x' || key.name === 'delete') && current?.kind === 'saved' && current.id === armedDelete)) setArmedDelete(null)
      const rowOf = (section: number) => ICONS.filter((icon) => icon.section === section)
      const iconAt = (section: number, column: number) => {
        const row = rowOf(section)
        return ICONS.indexOf(row[Math.min(column, row.length - 1)]!)
      }
      const lastSection = WINDOW_LAYOUT_SECTIONS.length - 1
      // Left and right stay inside their row of icons, and remember the column for the next vertical move.
      if (key.name === 'right' || key.sequence === 'l' || key.name === 'left' || key.sequence === 'h') {
        if (current?.kind === 'icon') {
          const row = rowOf(current.section)
          const column = Math.max(0, Math.min(row.length - 1, current.column + (key.name === 'right' || key.sequence === 'l' ? 1 : -1)))
          columnRef.current = column
          move(iconAt(current.section, column))
        }
        return true
      }
      if (key.name === 'down' || key.sequence === 'j') {
        if (current?.kind === 'icon') {
          columnRef.current = current.column
          move(current.section < lastSection ? iconAt(current.section + 1, current.column) : ICONS.length)
        } else move(Math.min(targets.length - 1, at + 1))
        return true
      }
      if (key.name === 'up' || key.sequence === 'k') {
        if (current?.kind === 'icon') {
          if (current.section > 0) move(iconAt(current.section - 1, current.column))
        } else if (at === ICONS.length) move(iconAt(lastSection, columnRef.current))
        else move(Math.max(0, at - 1))
        return true
      }
      // Tab steps between groups: each row of icons, Fullscreen, then the saved layouts.
      if (key.name === 'tab') {
        const starts = [
          ...WINDOW_LAYOUT_SECTIONS.map((_, index) => iconAt(index, 0)),
          ICONS.length,
          ...(targets.length > ICONS.length + 1 ? [ICONS.length + 1] : []),
        ]
        const here = starts.reduce((found, value, index) => (value <= at ? index : found), 0)
        move(starts[(here + (key.shift ? starts.length - 1 : 1)) % starts.length]!)
        return true
      }
      if (key.name === 'return' || key.name === 'space') {
        activate(current)
        return true
      }
      if (key.sequence === 'f') {
        onPick('fullscreen')
        return true
      }
      // Saving is named: a silent save of whatever the layout is now left an unlabelled row behind.
      if ((key.sequence === 'S' || key.sequence === 's') && onSave) {
        setEditing({ id: null, draft: '' })
        return true
      }
      if ((key.sequence === 'x' || key.name === 'delete') && current?.kind === 'saved') {
        requestDelete(current.id)
        return true
      }
      if (key.sequence === 'n' && onSave) {
        setEditing({ id: null, draft: '' })
        return true
      }
      if (key.sequence === 'r' && current?.kind === 'saved') {
        setEditing({ id: current.id, draft: saved.find((row) => row.id === current.id)?.name ?? '' })
        return true
      }
      if (key.sequence === 'u' && current?.kind === 'saved') {
        onUpdate?.(current.id)
        return true
      }
      // 1–9 pick an arrangement by position, as the icons read left to right.
      if (/^[1-9]$/.test(key.sequence)) {
        const icon = ICONS[Number(key.sequence) - 1]
        if (icon) onPick(icon.action)
      }
      return true
    },
    [move, editing, onRename, onUpdate, saved, activate, at, onClose, requestDelete, armedDelete, onPick, onSave, targets],
  )

  useEffect(() => {
    onKeyHandlerReady(handleKey)
  }, [handleKey, onKeyHandlerReady])

  // Clamped to the screen: icons wrap into more rows when narrow, the saved list scrolls past a few rows, and the preview goes first when short.
  const menuWidth = Math.max(24, Math.min(MENU_WIDTH, width - 2))
  const innerWidth = menuWidth - 4
  const perRow = Math.max(1, Math.floor((innerWidth + 2) / (ICON_WIDTH + 2)))
  const iconRowsFor = (count: number) => Math.ceil(count / perRow)
  const iconsHeight =
    WINDOW_LAYOUT_SECTIONS.reduce((sum, section) => sum + 1 + iconRowsFor(section.choices.length) * ICON_HEIGHT, 0) + (WINDOW_LAYOUT_SECTIONS.length - 1)
  const hasList = saved.length > 0 || !!onSave
  const fixedHeight = 2 + iconsHeight + 2 + 1 + (hasList ? 3 : 0) + (onSave ? 1 : 0) + 1 + (editing ? 2 : 0)
  const savedRoom = Math.max(1, Math.min(MAX_SAVED_ROWS, height - fixedHeight - 1))
  const savedVisible = Math.min(saved.length, savedRoom)
  const cursorSaved = at - ICONS.length - 1
  const savedStart = Math.max(0, Math.min(saved.length - savedVisible, cursorSaved >= 0 && cursorSaved < saved.length ? cursorSaved - savedVisible + 1 : 0))
  const baseHeight = fixedHeight + savedVisible
  const previewHeight = onPreview ? Math.min(9, Math.max(0, height - baseHeight - 2)) : 0
  const menuHeight = Math.min(height, baseHeight + previewHeight)
  const left = Math.max(0, Math.floor((width - menuWidth) / 2))
  const top = Math.max(0, Math.floor((height - menuHeight) / 2))

  const iconCell = (char: string, lit: boolean) => {
    if (char === 'r') return <span fg={lit ? theme.bg : theme.cyan}>{'█'}</span>
    if (char === 'p') return <span fg={lit ? theme.bg : theme.muted}>{'█'}</span>
    return <span fg={lit ? theme.bg : theme.dim}>{char === '·' ? '░' : ' '}</span>
  }
  const listRow = (id: string, index: number, children: React.ReactNode, onPress: () => void) => (
    <box
      key={id}
      id={id}
      flexDirection="row"
      height={1}
      backgroundColor={at === index ? theme.surface3 : undefined}
      onMouseOver={() => {
        if (!editing) move(index)
      }}
      onMouseDown={(event: { button: number; stopPropagation?: () => void }) => {
        if (event.button !== 0) return
        event.stopPropagation?.()
        onPress()
      }}
    >
      {children}
    </box>
  )

  const hint = editing
    ? 'enter saves · esc cancels'
    : target?.kind === 'saved'
      ? '⏎ restore · r rename · u update · x delete · esc close'
      : target?.kind === 'save'
        ? '⏎ save now · n name it · esc close'
        : '⏎ apply · 1-9 pick · tab next · f fullscreen · esc close'
  // What the highlighted choice does, including who decides where panes land.
  const description = !touched
    ? 'Numbers on the diagram are the window numbers.'
    : target?.kind === 'icon'
      ? `${WINDOW_LAYOUT_SECTIONS[target.section]!.choices[target.column]!.label} · ${target.action.startsWith('reader-') || target.action === 'main-stack' ? 'uses the focused window' : 'keeps window order'}`
      : target?.kind === 'saved'
        ? 'Restore this saved layout'
        : target?.kind === 'save'
          ? 'Save the current arrangement'
          : 'Fullscreen the focused window'

  return (
    <box
      position="absolute"
      top={top}
      left={left}
      width={menuWidth}
      height={menuHeight}
      zIndex={MODAL_CONTENT_Z_INDEX}
      border
      borderStyle="rounded"
      borderColor={theme.border2}
      backgroundColor={theme.surface}
      flexDirection="column"
      paddingX={1}
      title={title}
      titleColor={theme.cyan}
      // A press inside the menu is the menu's; the backdrop behind it closes on any other.
      onMouseDown={(event: { stopPropagation?: () => void }) => event.stopPropagation?.()}
    >
      {WINDOW_LAYOUT_SECTIONS.map((section, sectionIndex) => (
        <box key={section.title} flexDirection="column" marginTop={sectionIndex === 0 ? 0 : 1}>
          <text fg={theme.dim} wrapMode="none">
            {fitText(section.title, innerWidth)}
          </text>
          <box flexDirection="row" flexWrap="wrap" width={innerWidth} height={iconRowsFor(section.choices.length) * ICON_HEIGHT}>
            {section.choices.map((choice) => {
              const index = ICONS.findIndex((icon) => icon.action === choice.action)
              const selected = index === at
              const lit = choice.action === current
              return (
                <box
                  key={choice.action}
                  id={`window-layout:${choice.action}`}
                  width={ICON_WIDTH}
                  height={ICON_HEIGHT}
                  marginRight={2}
                  border
                  borderStyle="rounded"
                  title={`${index + 1}`}
                  titleColor={selected ? theme.cyan : theme.dim}
                  borderColor={selected || lit ? theme.cyan : theme.border}
                  backgroundColor={lit ? theme.cyan : selected ? theme.surface3 : theme.surface}
                  // Pointing at a choice selects it, so the line below names what a click would do.
                  onMouseOver={() => {
                    if (!editing) move(index)
                  }}
                  onMouseDown={(event: { button: number; stopPropagation?: () => void }) => {
                    if (event.button !== 0) return
                    event.stopPropagation?.()
                    move(index)
                    onPick(choice.action)
                  }}
                >
                  {choice.icon.map((row, rowIndex) => (
                    <SpanText key={rowIndex} wrapMode="none">
                      <span> </span>
                      {[...row].map((char, charIndex) => (
                        <span key={charIndex}>{iconCell(char, lit)}</span>
                      ))}
                    </SpanText>
                  ))}
                  <text fg={lit ? theme.bg : selected ? theme.text : theme.muted} wrapMode="none">
                    {fitText(` ${choice.short}`, ICON_WIDTH - 2)}
                  </text>
                </box>
              )
            })}
          </box>
        </box>
      ))}
      <box height={1} marginTop={1} border={['top']} borderStyle="single" borderColor={theme.border} />
      {listRow(
        'window-layout:fullscreen',
        ICONS.length,
        <>
          <text fg={theme.text} wrapMode="none">
            {'Fullscreen window'}
          </text>
          <box flexGrow={1} />
          <text fg={theme.cyan} wrapMode="none">
            {'f'}
          </text>
        </>,
        () => onPick('fullscreen'),
      )}
      {saved.length > 0 || onSave ? (
        <box marginTop={1} flexDirection="column" height={2}>
          <box height={1} border={['top']} borderStyle="single" borderColor={theme.border} />
          <text fg={theme.dim} wrapMode="none">
            Saved layouts
          </text>
        </box>
      ) : null}
      {saved.slice(savedStart, savedStart + savedVisible).map((row, offset) => {
        const index = savedStart + offset
        return listRow(
          `window-layout:saved:${row.id}`,
          ICONS.length + 1 + index,
          <>
            {armedDelete === row.id ? (
              <box width={menuWidth - 16} flexShrink={0} paddingLeft={2}>
                <KeyHints hint={`Delete "${row.name}"? x again deletes · esc keeps`} theme={theme} fg={theme.red} width={menuWidth - 18} />
              </box>
            ) : (
              <text fg={theme.text} width={menuWidth - 16} flexShrink={0} wrapMode="none">
                {fitText(`  ${row.name} · ${row.detail}`, menuWidth - 16)}
              </text>
            )}
            {onRename ? <WindowButton id={`window-layout:rename:${row.id}`} label=" r " theme={theme} onPress={() => rename(row.id)} /> : null}
            {onUpdate ? <WindowButton id={`window-layout:update:${row.id}`} label=" u " theme={theme} onPress={() => onUpdate(row.id)} /> : null}
            {onDelete ? (
              <WindowButton id={`window-layout:delete:${row.id}`} label=" × " theme={theme} tone="danger" onPress={() => requestDelete(row.id)} />
            ) : null}
          </>,
          () => onRestore?.(row.id),
        )
      })}
      {saved.length > savedVisible ? (
        <text fg={theme.dim} wrapMode="none">{`  ${savedStart + 1}-${savedStart + savedVisible} of ${saved.length} saved`}</text>
      ) : null}
      {onSave
        ? listRow(
            'window-layout:save',
            ICONS.length + 1 + saved.length,
            <text fg={theme.cyan} wrapMode="none">
              {'  + Save this layout'}
            </text>,
            () => onSave(),
          )
        : null}
      {editing ? (
        <box height={2} flexShrink={0} flexDirection="column">
          <KeyHints
            hint={editing.id ? 'Rename layout · enter saves · esc cancels' : 'Name this layout · enter saves · esc cancels'}
            theme={theme}
            fg={theme.cyan}
          />
          <input
            id="window-layout:name"
            focused
            value={editing.draft}
            maxLength={60}
            placeholder="Review, Debugging…"
            onInput={(draft: string) => setEditing((current) => (current ? { ...current, draft } : null))}
          />
        </box>
      ) : null}
      {previewHeight > 0 ? (
        <box id="window-layout:preview" height={previewHeight} flexShrink={0} flexDirection="column" overflow="hidden">
          <text fg={theme.dim} wrapMode="none">
            {fitText(previewDetail ?? 'Move onto a layout to preview it', innerWidth)}
          </text>
          <text fg={theme.cyan} wrapMode="none">
            {previewLines.slice(0, Math.max(0, previewHeight - 2)).join('\n')}
          </text>
          <text fg={theme.muted} wrapMode="none">
            {fitText(description, innerWidth)}
          </text>
        </box>
      ) : null}
      <KeyHints hint={hint} theme={theme} width={innerWidth} />
    </box>
  )
}
