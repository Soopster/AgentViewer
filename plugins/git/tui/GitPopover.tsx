/** @jsxImportSource @opentui/react */
import { KeyButton } from '../../../tui/opentui/shell/sdk'
import { useWindowVisible } from '../../../tui/opentui/shell/sdkDiff'
import { GitDivider } from './GitDivider'
import { GitBrowser } from './GitBrowser'
import { PopoverDetachButton, popoverRootProps, popoverFrameCells, ShortcutHelp, useTuiIcons, type ShortcutHelpGroup } from '../../../tui/opentui/shell/sdk'
import { SpanText, WindowedRows } from '../../../tui/opentui/shell/sdk'
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useReview } from '../../../lib/review/useReview'
import { localReviewTransport } from '../../../tui/opentui/shell/sdk'
import { reviewRangeKey, type ReviewTarget, type ReviewNote } from '../../../lib/review/types'
import { ReviewBoard, type ReviewBoardKey } from '../../../tui/opentui/shell/sdkDiff'
import { useRenderer } from '@opentui/react'
import type { MouseEvent, ScrollBoxRenderable } from '@opentui/core'
import type { SelectedLineRange } from '@pierre/diffs'
import type { TuiThemePalette } from '../../../tui/opentui/shell/sdk'
import { prepareGitFileTree, gitFileTreeDirectories as allDirPaths } from '../../../tui/opentui/shell/sdkDiff'
import { describeOperation, isConflictEntry, renameOriginLabel } from '../../../lib/gitWorkspaceStatus'
import { fetchGitData, fetchGitPaneContent, type GitData, type GitDiffSource, type GitStatusEntry, type GitTurnRef } from '../../../lib/gitProvider'
import { fetchSourceDiff, fetchSourceStatus, listGitTurnsForMenu } from '../../../lib/gitDiffSources'
import {
  DIFF_SOURCE_HEAD_ITEMS,
  diffSourceKey,
  diffSourceLabel,
  isSameSelection,
  resolveDiffSource,
  turnMenuItems,
  type DiffSourceMenuItem,
  type DiffSourceSelection,
} from '../../../lib/gitDiffSourceMenu'
import { readGitWatchFingerprint, runGitCommand } from '../../../lib/gitNodeProvider'
import { buildDiffCommentComposerPrompt } from '../../../lib/diffCommentComposer'
import {
  buildPierreDiffView,
  diffViewOf,
  diffDisplayPath,
  type TuiPierreDiffRow,
  type TuiPierreSplitRow,
  type TuiSplitRowSide,
} from '../../../tui/opentui/shell/sdkDiff'
import { buildDiffGeometry, diffRowAt, diffRowKeys, revealDiffScrollTop, type DiffGeometry } from '../../../tui/opentui/shell/sdkDiff'
import { applyDiffContext, nearestDiffContextGap } from '../../../tui/opentui/shell/sdkDiff'
import { useDiffContext } from '../../../tui/opentui/shell/sdkDiff'
import { fetchGitReviewStream } from './gitReviewStream'
import { useDiffHighlights } from '../../../tui/opentui/shell/sdkDiff'
import { useDiffSeen, useDiffViewport } from '../../../tui/opentui/shell/sdkDiff'
import { useGitDiffReviewActions, type ReviewActionKey } from './useGitDiffReviewActions'
import { type DiffCellSelection, sourceIndexAtCell } from '../../../tui/opentui/shell/sdkDiff'
import { DiffReviewActionsBar } from './DiffReviewActionsBar'
import { SELECTION_ASK_INTENTS, type SelectionAskInput } from '../../../lib/selectionAsk'
import { DiffCodeText, DiffStackRow, diffAppearance, diffRowBackground, formatDiffLineNumber } from '../../../tui/opentui/shell/sdkDiff'
import { DiffViewControls } from './DiffViewControls'
import { DiffStickyHeader } from './DiffStickyHeader'
import { buildDiffProgress } from './gitDiffProgress'
import { diffTextHeight, diffTextWidth, matchesDiffFile, resolveDiffLayout, type DiffLayoutMode } from '../../../tui/opentui/shell/sdkDiff'
import { createScrollVelocityState, velocityScrollStep } from '../../../tui/opentui/shell/sdkDiff'
import { readTuiDiffReviewState, tuiDiffReviewStorageKey, writeTuiDiffReviewState, type TuiDiffReviewNote } from '../../../lib/tuiDiffReviewState'

// ---------------------------------------------------------------------------
// Git data types
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Pane definitions
// ---------------------------------------------------------------------------

type PaneId = 0 | 1 | 2 | 3 | 4

const REVIEW_HELP: readonly ShortcutHelpGroup[] = [
  {
    title: 'Navigation',
    rows: [
      ['Tab / Shift+Tab', 'Move focus between files and diff'],
      ['j/k or ↑/↓', 'Move in the focused pane'],
      ['h/l or ←/→', 'Fold folders or pan the diff'],
      ['Enter', 'Toggle folder'],
      ['t', 'Choose comparison source'],
      ['W', 'Toggle watching'],
      ['r', 'Refresh'],
      ['Esc', 'Back / close'],
    ],
  },
  {
    title: 'Diff display',
    rows: [
      ['v', 'Toggle plain / parsed diff'],
      ['s / S', 'Cycle layout / restore automatic layout'],
      ['z', 'Toggle line wrapping'],
      ['T', 'Cycle tab width'],
      ['n', 'Toggle line numbers'],
      ['m', 'Toggle hunk headers'],
      ['{ / }', 'Previous / next hunk'],
      ['e / c', 'Expand / collapse context'],
      ['/', 'Filter files'],
      ['Ctrl+F', 'Find in diff'],
      ['Ctrl+R / Ctrl+G', 'Previous / next match'],
      ['y / Y', 'Copy new / old selection'],
    ],
  },
  {
    title: 'Review',
    rows: [
      ['Shift+j/k', 'Extend selected range'],
      ['a', 'Add note'],
      ['x', 'Delete note'],
      ['R', 'Open checklist'],
      ['A', 'Send note to composer'],
      ['Ctrl+A', 'Ask agent about selection (when available)'],
    ],
  },
  {
    title: 'File pane',
    rows: [
      ['[ / ]', 'Resize file pane'],
      ['w', 'Toggle wide pane'],
      ['-', 'Hide file pane'],
      ['1–4', 'Select section (standalone view)'],
      ['p', 'Open pull requests'],
    ],
  },
]

const PANE_TITLES: Record<PaneId, string> = {
  0: 'Unstaged changes',
  1: 'Status',
  2: 'Review',
  3: 'Branches',
  4: 'Commits',
}

// ---------------------------------------------------------------------------
// Panel scrollbar
// ---------------------------------------------------------------------------

function PanelScrollbar({ total, viewportH, scrollTop, theme }: { total: number; viewportH: number; scrollTop: number; theme: TuiThemePalette }) {
  if (total <= viewportH) return null
  const thumbH = Math.max(1, Math.round((viewportH / total) * viewportH))
  const maxTop = Math.max(1, total - viewportH)
  const thumbTop = Math.round((scrollTop / maxTop) * (viewportH - thumbH))
  return (
    <box width={1} flexDirection="column">
      {Array.from({ length: viewportH }, (_, i) => {
        const isThumb = i >= thumbTop && i < thumbTop + thumbH
        return (
          <box key={i} width={1}>
            <text fg={isThumb ? theme.muted : theme.dim}>{isThumb ? '█' : '▏'}</text>
          </box>
        )
      })}
    </box>
  )
}

function fitTerminalText(text: string, width: number): string {
  if (width <= 0) return ''
  if (text.length <= width) return text
  if (width === 1) return '…'
  return `${text.slice(0, width - 1)}…`
}

// Stable semantic note anchor — survives diff re-parses as long as the line exists.
// Format: "<filePath>:<side>:<lineNum>"  e.g. "src/foo.ts:new:42"
function stackRowAnchor(row: TuiPierreDiffRow, filePath: string | null): string | null {
  const fp = filePath ?? 'unknown'
  if (row.newLine !== undefined) return `${fp}:new:${row.newLine}`
  if (row.oldLine !== undefined) return `${fp}:old:${row.oldLine}`
  return null
}

function splitRowAnchor(row: TuiPierreSplitRow, filePath: string | null): string | null {
  const fp = filePath ?? 'unknown'
  if (row.right?.lineNum !== undefined) return `${fp}:new:${row.right.lineNum}`
  if (row.left?.lineNum !== undefined) return `${fp}:old:${row.left.lineNum}`
  return null
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max))
}

function splitSideFg(side: TuiSplitRowSide, theme: TuiThemePalette): string {
  if (side.kind === 'deletion') return theme.red
  if (side.kind === 'addition') return theme.green
  return theme.text
}

function splitSideBg(side: TuiSplitRowSide, theme: TuiThemePalette): string | undefined {
  if (side.kind === 'deletion') return theme.diffRemoveBg
  if (side.kind === 'addition') return theme.diffAddBg
  if (side.kind === 'empty') return theme.surface2
  return undefined
}

function nextHunkRowIndex(rows: Array<TuiPierreDiffRow | TuiPierreSplitRow>, currentIndex: number, direction: 1 | -1, showHunkHeaders: boolean): number | null {
  if (rows.length === 0) return null
  const hunkIndexes = rows.map((row, index) => (row.tone === 'hunk' ? index : -1)).filter((index) => index >= 0)
  if (hunkIndexes.length === 0) return null

  const next =
    direction > 0
      ? (hunkIndexes.find((index) => index > currentIndex) ?? hunkIndexes[0])
      : ([...hunkIndexes].reverse().find((index) => index < currentIndex) ?? hunkIndexes[hunkIndexes.length - 1])
  if (showHunkHeaders) return next

  for (let index = next + 1; index < rows.length; index += 1) {
    if (rows[index]?.tone !== 'hunk') return index
  }
  return next
}

function splitSideIndicator(side: TuiSplitRowSide): string {
  if (side.kind === 'deletion') return '-'
  if (side.kind === 'addition') return '+'
  return ' '
}

function renderSplitSide(
  side: TuiSplitRowSide | undefined,
  sideW: number,
  textW: number,
  theme: TuiThemePalette,
  showLineNumbers: boolean,
  gutterCols: number,
  gutterDigits: number,
  tabWidth: number,
  wrap: boolean,
  offset: number,
  height: number,
  searchQuery: string,
  /** The line between the sides, where this one has no background to paint under it. */
  divider?: { text: string; fg: string },
) {
  if (!side || side.kind === 'empty') {
    return <box width={sideW} height={height} backgroundColor={theme.surface2} />
  }
  const fg = splitSideFg(side, theme)
  const bg = splitSideBg(side, theme)
  const indicator = splitSideIndicator(side)
  const code = (
    <DiffCodeText
      gutter={[
        ...(divider ? [divider] : []),
        ...(showLineNumbers ? [{ text: `${formatDiffLineNumber(side.lineNum, gutterDigits)} `, fg: theme.dim }] : []),
        { text: ` ${indicator} `, fg },
      ]}
      text={side.text || ' '}
      spans={side.spans}
      searchQuery={searchQuery}
      searchFg={theme.bg}
      searchBg={theme.amber}
      columns={textW}
      tabWidth={tabWidth}
      wrap={wrap}
      offset={offset}
      fg={fg}
    />
  )
  // Most lines are unchanged ones, and an element that paints nothing is still native memory.
  return bg ? (
    <box width={sideW} height={height} flexShrink={0} flexDirection="row" backgroundColor={bg}>
      {code}
    </box>
  ) : (
    code
  )
}

// ─── Inline note rendering helpers ───────────────────────────────────────────

type DraftNote = { filePath: string; rowKey: string; range: SelectedLineRange; lineLabel: string; text: string }
type DiffNote = { filePath: string; range: SelectedLineRange; text: string } & Partial<ReviewNote>

type DiffSelectionPoint = {
  lineNumber: number
  side: SelectedLineRange['side']
}

type DiffSelectionSpan = {
  filePath: string
  startIndex: number
  endIndex: number
  selection: SelectedLineRange
  key: string
  label: string
}

function diffSelectionPointForStackRow(row: TuiPierreDiffRow): DiffSelectionPoint | null {
  if (row.newLine !== undefined) return { lineNumber: row.newLine, side: 'additions' }
  if (row.oldLine !== undefined) return { lineNumber: row.oldLine, side: 'deletions' }
  return null
}

function diffSelectionPointForSplitRow(row: TuiPierreSplitRow): DiffSelectionPoint | null {
  if (row.right?.lineNum !== undefined) return { lineNumber: row.right.lineNum, side: 'additions' }
  if (row.left?.lineNum !== undefined) return { lineNumber: row.left.lineNum, side: 'deletions' }
  return null
}

function diffSelectionPointForRow(row: TuiPierreDiffRow | TuiPierreSplitRow): DiffSelectionPoint | null {
  const splitRow = row as TuiPierreSplitRow
  if (splitRow.left !== undefined || splitRow.right !== undefined) {
    return diffSelectionPointForSplitRow(splitRow)
  }
  return diffSelectionPointForStackRow(row as TuiPierreDiffRow)
}

function diffSelectionKey(filePath: string | null, selection: SelectedLineRange): string {
  return reviewRangeKey(filePath ?? 'unknown', selection)
}

function diffSelectionLineLabel(selection: SelectedLineRange): string {
  const start = `L${selection.start}${selection.side === 'deletions' ? ' (old)' : ''}`
  const end = `L${selection.end}${selection.endSide === 'deletions' ? ' (old)' : ''}`
  return selection.start === selection.end && selection.side === selection.endSide ? start : `${start} → ${end}`
}

function diffSelectionSpanFromRowRange(
  filePath: string | null,
  rows: Array<TuiPierreDiffRow | TuiPierreSplitRow>,
  startIndex: number,
  endIndex: number,
): DiffSelectionSpan | null {
  if (rows.length === 0) return null
  const anchorIndex = clampNumber(startIndex, 0, rows.length - 1)
  const selectedPath = rows[anchorIndex]?.filePath ?? filePath ?? 'git diff'
  const lower = clampNumber(Math.min(startIndex, endIndex), 0, rows.length - 1)
  const upper = clampNumber(Math.max(startIndex, endIndex), 0, rows.length - 1)
  let lo = -1
  let hi = -1
  let startPoint: DiffSelectionPoint | null = null
  let endPoint: DiffSelectionPoint | null = null
  for (let index = lower; index <= upper; index += 1) {
    if ((rows[index]!.filePath ?? filePath ?? 'git diff') !== selectedPath) continue
    const point = diffSelectionPointForRow(rows[index]!)
    if (!point) continue
    if (!startPoint) {
      startPoint = point
      lo = index
    }
    endPoint = point
    hi = index
  }
  if (!startPoint || !endPoint) return null
  const selection: SelectedLineRange = {
    start: startPoint.lineNumber,
    side: startPoint.side,
    end: endPoint.lineNumber,
    endSide: endPoint.side,
  }
  return {
    filePath: selectedPath,
    startIndex: lo,
    endIndex: hi,
    selection,
    key: diffSelectionKey(selectedPath, selection),
    label: diffSelectionLineLabel(selection),
  }
}

function diffSelectionSpanFromSelection(
  filePath: string | null,
  rows: Array<TuiPierreDiffRow | TuiPierreSplitRow>,
  selection: SelectedLineRange,
): DiffSelectionSpan | null {
  if (rows.length === 0) return null
  let startIndex = -1
  let endIndex = -1
  for (let index = 0; index < rows.length; index += 1) {
    if (rows[index]!.filePath && rows[index]!.filePath !== filePath) continue
    const row = rows[index]!
    const oldLine = (row as TuiPierreSplitRow).left?.lineNum ?? (row as TuiPierreDiffRow).oldLine
    const newLine = (row as TuiPierreSplitRow).right?.lineNum ?? (row as TuiPierreDiffRow).newLine
    const startLine = selection.side === 'deletions' ? oldLine : newLine
    const endLine = selection.endSide === 'deletions' ? oldLine : newLine
    if (startIndex === -1 && startLine === selection.start) startIndex = index
    if (endLine === selection.end) endIndex = index
  }
  if (startIndex === -1 || endIndex === -1 || endIndex < startIndex) return null
  return {
    filePath: filePath ?? 'git diff',
    startIndex,
    endIndex,
    selection,
    key: diffSelectionKey(filePath, selection),
    label: diffSelectionLineLabel(selection),
  }
}

/** The selected rows as unified-diff lines, whichever layout they were picked in. */
function diffSpanText(rows: Array<TuiPierreDiffRow | TuiPierreSplitRow>, startIndex: number, endIndex: number): string {
  const lines: string[] = []
  for (let index = startIndex; index <= endIndex; index += 1) {
    const row = rows[index]
    if (!row) continue
    if ('left' in row || 'right' in row) {
      const split = row as TuiPierreSplitRow
      if (split.left?.kind === 'context') lines.push(` ${split.left.text}`)
      else {
        if (split.left?.kind === 'deletion') lines.push(`-${split.left.text}`)
        if (split.right?.kind === 'addition') lines.push(`+${split.right.text}`)
      }
      continue
    }
    const tone = row.tone
    if (tone === 'addition') lines.push(`+${(row as TuiPierreDiffRow).text}`)
    else if (tone === 'deletion') lines.push(`-${(row as TuiPierreDiffRow).text}`)
    else if (tone === 'context') lines.push(` ${(row as TuiPierreDiffRow).text}`)
  }
  return lines.join('\n')
}

const ASK_MENU_TEXT = SELECTION_ASK_INTENTS.map(({ key, label }) => `${key} ${label.toLowerCase()}`).join(' · ')

function reviewFileContext(rows: TuiPierreDiffRow[], filePath: string): string {
  return rows
    .filter((row) => row.filePath === filePath)
    .map((row) => `${row.indicator ?? ''}${row.text}`)
    .join('\n')
}

function renderNoteDraft(draft: DraftNote, width: number, filePath: string | null, theme: TuiThemePalette) {
  const header = [filePath ?? '', draft.lineLabel].filter(Boolean).join(' ')
  const displayText = draft.text || 'Write a note…'
  return (
    <box width={width} height={6} flexShrink={0} flexDirection="column" border borderStyle="single" borderColor={theme.cyan} paddingX={1}>
      <box>
        <text fg={theme.cyan} wrapMode="none">
          {fitTerminalText(`Draft note${header ? ` — ${header}` : ''}`, width - 4)}
        </text>
      </box>
      <box height={2}>
        <text fg={draft.text ? theme.text : theme.dim} wrapMode="none">
          {`${displayText}${draft.text ? '▋' : ''}`}
        </text>
      </box>
      <box flexDirection="row" paddingY={0}>
        <box flexGrow={1} />
        <KeyButton text="Save (^S)  " keyLabel="^s" fg={theme.green} theme={theme} />
        <KeyButton text="Cancel (Esc)" keyLabel="esc" fg={theme.muted} theme={theme} />
      </box>
    </box>
  )
}

function renderNoteCard(note: DiffNote, width: number, filePath: string | null, theme: TuiThemePalette, lineLabel: string, onSendToComposer?: () => void) {
  if (!note.text) return null
  const header = [filePath ?? '', lineLabel].filter(Boolean).join(' ')
  return (
    <box
      width={width}
      height={3 + note.text.split('\n').length + (onSendToComposer ? 1 : 0)}
      flexShrink={0}
      flexDirection="column"
      border
      borderStyle="single"
      borderColor={theme.violet}
      paddingX={1}
    >
      <box flexDirection="row">
        <text fg={theme.violet} wrapMode="none">
          {fitTerminalText(
            `${note.author === 'agent' ? 'Agent note' : 'Note'}${note.replies?.length ? ` (${note.replies.length} replies · R)` : ''}${header ? ` — ${header}` : ''}`,
            width - 6,
          )}
        </text>
        <box flexGrow={1} />
        {onSendToComposer ? (
          <text fg={theme.green} wrapMode="none">
            {' '}
            A:composer
          </text>
        ) : null}
        <text fg={theme.dim} wrapMode="none">
          {' '}
          x:del
        </text>
      </box>
      <box>
        <text fg={theme.text} wrapMode="none">
          {note.text}
        </text>
      </box>
      {onSendToComposer ? (
        <box flexDirection="row">
          <box flexGrow={1} />
          <text
            fg={theme.green}
            wrapMode="none"
            onMouseUp={(event) => {
              event.stopPropagation()
              onSendToComposer()
            }}
          >
            Send to composer
          </text>
        </box>
      ) : null}
    </box>
  )
}

// ---------------------------------------------------------------------------
// GitPopover component
// ---------------------------------------------------------------------------

export type GitKeyEvent = { name: string; ctrl: boolean; shift: boolean; sequence: string; eventType?: string; repeated?: boolean }
type FocusSide = 'left' | 'right'
type FileDiffMode = 'text' | 'viewer'
type LeftPaneMode = 'normal' | 'expanded' | 'hidden'

const EMPTY_DIFF_NOTES = new Map<string, DiffNote>()
const EMPTY_DIFF_ROWS: TuiPierreDiffRow[] = []
const EMPTY_SPLIT_ROWS: TuiPierreSplitRow[] = []

const LEFT_PANE_MIN_WIDTH = 24
const DIFF_BADGE_WIDTH = 3 // "[+]" badge column reserved on each stack-view diff row
const LEFT_PANE_DEFAULT_MAX_WIDTH = 40
const LEFT_PANE_RIGHT_MIN_WIDTH = 44
const LEFT_PANE_EXPANDED_RATIO = 0.5
const LEFT_PANE_RESIZE_STEP = 4
const EMPTY_TREE_SHA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
/** While watching, polls that find the same status fingerprint skip the full read, except every this-many. */
const WATCH_FULL_READ_EVERY = 5

export type GitPopoverProps = {
  /** Whether this surface owns native input focus in the shared window host. */
  focused?: boolean
  refreshRevision?: string | number
  onRepositoryChange?: () => void
  onBusyChange?: (busy: boolean) => void
  initialFilePath?: string
  embedded?: boolean
  initialSource?: DiffSourceSelection
  onWorkspace?: () => void
  cwd?: string | null
  /** Scopes the turn list to the session being read. Without it the menu offers
   *  every turn taken in the repo, which is what a repo-wide review wants. */
  sessionId?: string | null
  scopeLabel?: string
  zIndex?: number
  /** Docked in the surface panel: fill the given box in flow, no scrim margin. */
  docked?: boolean
  /** Shows the `⧉ window` button: break the popover out into a window. */
  onDetach?: () => void
  theme: TuiThemePalette
  width: number
  height: number
  onClose: () => void
  onKeyHandlerReady: (handler: (key: GitKeyEvent) => boolean | void) => void
  onKeyCaptureChange?: (capture: boolean) => void
  onClipboardWrite?: (text: string) => Promise<void>
  onSendDiffNoteToComposer?: (prompt: string) => void
  /** Hand the lines under the diff cursor to an agent, with what to do with them. */
  onAskAgent?: (request: SelectionAskInput) => void
}

// The widest the view-controls row gets (`auto:unified`, a four-digit pan
// offset), and the least the review actions need beside it.
const DIFF_CONTROLS_WIDTH = 62
const DIFF_REVIEW_ACTIONS_MIN_WIDTH = 48

export function GitPopover(props: GitPopoverProps) {
  return <GitBrowser {...props} />
}

export function GitReviewPopover({
  embedded = false,
  initialSource,
  initialFilePath,
  refreshRevision,
  onWorkspace,
  cwd,
  sessionId,
  scopeLabel,
  zIndex = 50,
  docked = false,
  onDetach,
  theme,
  width,
  height,
  onClose,
  onKeyHandlerReady,
  onSendDiffNoteToComposer,
  onAskAgent,
  onClipboardWrite,
  onKeyCaptureChange,
}: GitPopoverProps) {
  const icons = useTuiIcons()
  const visible = useWindowVisible()
  const reviewSearchEditingRef = useRef(false)
  const reviewActionKeyRef = useRef<(key: ReviewActionKey) => boolean>(() => false)
  const focusDiff = useCallback(() => setFocusSide('right'), [])
  const selectSearchRow = useCallback((index: number) => {
    setDiffCursorRow(index)
    setDiffSelectionAnchorRow(null)
  }, [])
  const repoCwd = cwd || process.cwd()
  const [data, setData] = useState<GitData | null>(null)
  // The watcher already fetched this exact snapshot's patch for comparison.
  const watchedPatch = useRef<{ data: GitData; patch: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [contentLoading, setContentLoading] = useState(false)
  const [pane, setPane] = useState<PaneId>(2)
  const [focusSide, setFocusSide] = useState<FocusSide>('left')
  const [fileDiffMode, setFileDiffMode] = useState<FileDiffMode>('viewer')
  const [diffLayoutMode, setDiffLayoutMode] = useState<DiffLayoutMode>('auto')
  const [wrapDiffLines, setWrapDiffLines] = useState(false)
  const [diffTabWidth, setDiffTabWidth] = useState<2 | 4 | 8>(4)
  const [horizontalOffset, setHorizontalOffset] = useState(0)
  const [fileFilter, setFileFilter] = useState('')
  const [filterEditing, setFilterEditing] = useState(false)
  const filterEditingRef = useRef(false)
  const [jumpFilePath, setJumpFilePath] = useState<string | undefined>()
  const normalizedFilter = fileFilter.trim().toLocaleLowerCase()
  // Stack and split rows repeat the same file path for every line.
  const fileMatches = useMemo(() => {
    const matches = new Map<string, boolean>()
    return (path: string) => {
      const known = matches.get(path)
      if (known !== undefined) return known
      const match = matchesDiffFile(path, normalizedFilter)
      matches.set(path, match)
      return match
    }
  }, [normalizedFilter, data])
  const closeFileFilter = useCallback(() => {
    filterEditingRef.current = false
    setFilterEditing(false)
  }, [])
  const [showLineNumbers, setShowLineNumbers] = useState(true)
  const [showHunkHeaders, setShowHunkHeaders] = useState(true)
  const [diffCursorRow, setDiffCursorRow] = useState(0)
  const [diffSelectionAnchorRow, setDiffSelectionAnchorRow] = useState<number | null>(null)
  const [mouseCellSelection, setMouseCellSelection] = useState<DiffCellSelection | null>(null)
  const mouseCellSelectionRef = useRef<DiffCellSelection | null>(null)
  const [reviewBoardOpen, setReviewBoardOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const helpScroll = useRef<ScrollBoxRenderable>(null)
  const boardKeyRef = useRef<(key: ReviewBoardKey) => void>(() => {})
  const [reviewTarget, setReviewTarget] = useState<ReviewTarget | null>(null)
  const [draftNote, setDraftNote] = useState<DraftNote | null>(null)
  // `?` arms this with the lines under the diff cursor; the next key says what to ask.
  const [askSpan, setAskSpan] = useState<Omit<SelectionAskInput, 'intent'> | null>(null)
  const openFileFilter = useCallback(() => {
    if (draftNote) return
    filterEditingRef.current = true
    setFilterEditing(true)
  }, [draftNote])
  const [leftPaneMode, setLeftPaneMode] = useState<LeftPaneMode>('normal')
  const [leftPaneWidth, setLeftPaneWidth] = useState(LEFT_PANE_DEFAULT_MAX_WIDTH)
  const [fileJumpRevision, setFileJumpRevision] = useState(0)
  const [treeCursor, setTreeCursor] = useState(0)
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set())
  const [branchIndex, setBranchIndex] = useState(0)
  const [commitIndex, setCommitIndex] = useState(0)
  const [commitRangeAnchorIndex, setCommitRangeAnchorIndex] = useState<number | null>(null)
  const [watching, setWatching] = useState(false)
  const [sourceSelection, setSourceSelection] = useState<DiffSourceSelection>(initialSource ?? { kind: 'working' })
  const [turns, setTurns] = useState<GitTurnRef[]>([])
  const [turnsScoped, setTurnsScoped] = useState(false)
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false)
  const [sourceMenuCursor, setSourceMenuCursor] = useState(0)
  // Enter reads the cursor from here, not from the key handler's closure: keys
  // arriving faster than React re-renders (key repeat) would otherwise every
  // one of them see the cursor as it was before the first of them moved it.
  const sourceMenuCursorRef = useRef(0)
  // Likewise for the open flag: a key arriving in the same tick as the 't' that
  // opened the menu would otherwise fall through to the file tree underneath.
  const sourceMenuOpenRef = useRef(false)
  const diffScrollRef = useRef<ScrollBoxRenderable>(null)
  const fileTreeScrollRef = useRef<ScrollBoxRenderable>(null)
  const branchesScrollRef = useRef<ScrollBoxRenderable>(null)
  const commitsScrollRef = useRef<ScrollBoxRenderable>(null)
  const rightContentRequestRef = useRef(0)
  const refreshRequestRef = useRef(0)
  const watchInFlightRef = useRef(false)
  const watchSignatureRef = useRef('')
  const rightContentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Ref so handleKey can read rightDiffView without a circular dep issue
  const maxHorizontalOffsetRef = useRef(0)
  const rightDiffViewRef = useRef<ReturnType<typeof buildPierreDiffView>>(null)
  // Ref so handleKey always sees the latest selectedFilePath without stale closure issues
  const selectedFilePathRef = useRef<string | null>(null)
  // Mouse hover state for the diff badge ([+] affordance)
  const [hoveredDiffRowKey, setHoveredDiffRowKey] = useState<string | null>(null)
  const hoverIdleTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [scrollVelocityRef] = useState(() => ({ current: createScrollVelocityState() }))
  const renderer = useRenderer()

  const sourceMenuItems = useMemo<DiffSourceMenuItem[]>(
    // Flattened rather than a "Turn ▸" submenu: with only a cursor to move,
    // one list is fewer keys than a list plus a nested one.
    () => [...DIFF_SOURCE_HEAD_ITEMS, ...turnMenuItems(turns)],
    [turns],
  )

  const diffSource = useMemo<GitDiffSource>(() => resolveDiffSource(sourceSelection, turns), [sourceSelection, turns])
  const sourceKey = diffSourceKey(diffSource)
  const activeSourceKeyRef = useRef(sourceKey)
  useLayoutEffect(() => {
    activeSourceKeyRef.current = sourceKey
  }, [sourceKey])
  const noteScope = JSON.stringify([repoCwd, sourceKey])
  const reviewStateKey = tuiDiffReviewStorageKey(repoCwd, sourceKey)
  const reviewStateHydratedRef = useRef<string | null>(null)
  useEffect(() => {
    if (reviewStateHydratedRef.current === reviewStateKey) return
    const saved = readTuiDiffReviewState(reviewStateKey)
    reviewStateHydratedRef.current = reviewStateKey
    setDiffLayoutMode(saved.preferences.layoutMode)
    setWrapDiffLines(saved.preferences.wrap)
    setDiffTabWidth(saved.preferences.tabWidth)
    setHorizontalOffset(saved.preferences.horizontalOffset)
    setShowLineNumbers(saved.preferences.showLineNumbers)
    setShowHunkHeaders(saved.preferences.showHunkHeaders)
  }, [noteScope, reviewStateKey])
  useEffect(() => {
    if (reviewStateHydratedRef.current !== reviewStateKey) return
    const notes = readTuiDiffReviewState(reviewStateKey).notes
    writeTuiDiffReviewState(reviewStateKey, {
      preferences: {
        layoutMode: diffLayoutMode,
        wrap: wrapDiffLines,
        tabWidth: diffTabWidth,
        horizontalOffset,
        showLineNumbers,
        showHunkHeaders,
      },
      notes,
    })
  }, [diffLayoutMode, diffTabWidth, horizontalOffset, noteScope, reviewStateKey, showHunkHeaders, showLineNumbers, wrapDiffLines])
  const sourceLabel = diffSourceLabel(sourceSelection, turns)
  // Conflicts are counted from the working tree alone: another source's file
  // list has no unmerged entries to count.
  const operationNotice = useMemo(
    () =>
      data
        ? describeOperation({
            operation: data.operation ?? null,
            conflicts: sourceSelection.kind === 'working' ? data.status.filter((entry) => isConflictEntry(entry.x, entry.y)).length : 0,
          })
        : null,
    [data, sourceSelection.kind],
  )
  // Said once, at the top of the picker: the numbering below is the repo's, not
  // this session's, and reading it as this session's would be wrong.
  const turnsScopedNotice = sessionId && !turnsScoped && turns.length > 0 ? 'no turns for this session — showing all' : null

  /** A non-working source replaces the file list only: branch, upstream and the
   *  commit/branch panes describe the repository, not the change set. */
  const loadGitData = useCallback(
    async (source: GitDiffSource): Promise<GitData> => {
      const next = await fetchGitData(repoCwd, runGitCommand)
      if (source.kind === 'working')
        return {
          ...next,
          status: next.status.map((entry) => (entry.x === 'R' || entry.y === 'R' ? { ...entry, path: entry.path.split(' -> ').at(-1) ?? entry.path } : entry)),
        }
      return { ...next, status: await fetchSourceStatus(repoCwd, runGitCommand, source) }
    },
    [repoCwd],
  )

  const refreshGitData = useCallback(async () => {
    const requestId = ++refreshRequestRef.current
    setLoading(true)
    try {
      const next = await loadGitData(diffSource)
      if (requestId !== refreshRequestRef.current || activeSourceKeyRef.current !== sourceKey) return
      setData(next)
    } catch {
      // Keep the last complete review visible when a transient Git read fails.
    } finally {
      if (requestId === refreshRequestRef.current) {
        setLoading(false)
      }
    }
  }, [diffSource, loadGitData, repoCwd, sourceKey])

  // Turn checkpoints are their own list: the menu needs them before a selection
  // can resolve, and they change only when an agent turn starts.
  useEffect(() => {
    let cancelled = false
    void listGitTurnsForMenu(repoCwd, sessionId)
      .then((next) => {
        if (cancelled) return
        setTurns(next.turns)
        setTurnsScoped(next.scoped)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [repoCwd, sessionId])

  // Refresh on mount and whenever the diff source changes. Keyed on the source's
  // identity, not on `refreshGitData`'s: that callback is rebuilt when the turn
  // list arrives, and depending on it blanked a review that had just loaded and
  // read it all over again.
  const refreshGitDataRef = useRef(refreshGitData)
  useLayoutEffect(() => {
    refreshGitDataRef.current = refreshGitData
  }, [refreshGitData])
  useEffect(() => {
    setData(null)
    watchSignatureRef.current = ''
    watchedPatch.current = null
    void refreshGitDataRef.current()
  }, [repoCwd, sourceKey, refreshRevision])

  // Watching is opt-in and only runs while the review panel is mounted. The
  // patch fingerprint catches edits to an already-changed file as well as
  // changes to Git status, while setData is skipped for unchanged snapshots.
  useEffect(() => {
    if (!visible || !watching) return
    let cancelled = false
    // A full read is ten or more git launches; most polls find nothing new, which one
    // status and a stat of the changed files can tell. Every fifth poll reads anyway,
    // for what the fingerprint does not cover (other branches, a moved base).
    let fingerprint: string | null = null
    let skipped = 0
    const poll = async () => {
      if (watchInFlightRef.current) return
      watchInFlightRef.current = true
      try {
        const nextFingerprint = await readGitWatchFingerprint(repoCwd).catch(() => null)
        if (nextFingerprint !== null && nextFingerprint === fingerprint && skipped < WATCH_FULL_READ_EVERY - 1) {
          skipped += 1
          return
        }
        fingerprint = nextFingerprint
        skipped = 0
        const next = await loadGitData(diffSource)
        const patch = await fetchGitReviewStream(repoCwd, runGitCommand, diffSource, next.status)
        const signature = JSON.stringify([next.branch, next.upstream, next.ahead, next.behind, next.status, next.branches, next.commits, patch])
        if (!cancelled && signature !== watchSignatureRef.current) {
          watchSignatureRef.current = signature
          watchedPatch.current = { data: next, patch }
          setData(next)
        }
      } catch {
        // A failed observation does not replace the last complete review.
      } finally {
        watchInFlightRef.current = false
      }
    }
    void poll()
    const timer = setInterval(() => {
      void poll()
    }, 2000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [visible, diffSource, loadGitData, repoCwd, watching])

  const fullTree = useMemo(() => prepareGitFileTree(data?.status ?? []), [data])
  const filteredTree = useMemo(
    () => (normalizedFilter && data ? prepareGitFileTree(data.status.filter((entry) => fileMatches(entry.path))) : fullTree),
    [data, fullTree, normalizedFilter, fileMatches],
  )

  // When data loads, expand all dirs and place cursor on the first file node
  useEffect(() => {
    if (!data) return
    const dirs = allDirPaths(data.status)
    setExpandedDirs(dirs)
    // Compute nodes inline so we can find the first file without waiting for
    // visibleNodes to recompute in a separate render cycle.
    const nodes = fullTree.visibleNodes(dirs)
    const firstFile = nodes.findIndex((n) => n.kind === 'file')
    const previousFile = nodes.findIndex((node) => node.kind === 'file' && node.path === (initialFilePath ?? selectedFilePathRef.current))
    setTreeCursor(previousFile >= 0 ? previousFile : firstFile >= 0 ? firstFile : 0)
    branchesScrollRef.current?.scrollTo(0)
    commitsScrollRef.current?.scrollTo(0)
  }, [data, fullTree, initialFilePath])

  // Visible tree nodes (recomputed when data or expanded state changes)
  const visibleNodes = useMemo(() => filteredTree.visibleNodes(expandedDirs), [filteredTree, expandedDirs])

  // The file selected by the tree cursor (skip dirs for diff purposes)
  const selectedFilePath = useMemo(() => {
    const node = visibleNodes[treeCursor]
    return node?.kind === 'file' ? node.path : null
  }, [visibleNodes, treeCursor])

  // Count the comparison's files, including files inside collapsed directories.
  const orderedFilePaths = filteredTree.paths
  const fileCount = orderedFilePaths.length
  const filePosition = selectedFilePath ? orderedFilePaths.indexOf(selectedFilePath) + 1 : 0

  useEffect(() => {
    if (initialFilePath) {
      setJumpFilePath(initialFilePath)
      setFileJumpRevision((value) => value + 1)
    }
  }, [initialFilePath])

  // Keep the file tree scrollbox centred on the cursor row.
  useEffect(() => {
    fileTreeScrollRef.current?.scrollTo(Math.max(0, treeCursor - 2))
  }, [treeCursor])

  useEffect(() => {
    branchesScrollRef.current?.scrollTo(Math.max(0, branchIndex - 1))
  }, [branchIndex])

  useEffect(() => {
    commitsScrollRef.current?.scrollTo(Math.max(0, commitIndex - 1))
  }, [commitIndex])

  // Right-panel content is loaded in an effect so git commands do not block render.
  const [rightContent, setRightContent] = useState('Loading…')
  const { expansions: contextExpansions, change: changeContext } = useDiffContext(repoCwd, rightContent)
  const contentKey = JSON.stringify([repoCwd, sourceKey, pane, pane === 3 ? branchIndex : null, pane === 4 ? commitIndex : null])
  const [loadedContentKey, setLoadedContentKey] = useState('')
  const loadedContentKeyRef = useRef('')
  const reviewReady = visible && pane === 2 && loadedContentKey === contentKey && rightContent !== 'Loading…'
  const review = useReview(localReviewTransport, repoCwd, sourceKey, 'TUI Git', reviewReady ? rightContent : undefined, reviewReady)
  const diffNotes = review.notes as Map<string, DiffNote>
  const setDiffNotes = review.setNotes
  const navigateReview = useCallback((target: ReviewTarget) => {
    setFileFilter('')
    setPane(2)
    setFileDiffMode('viewer')
    setFocusSide('right')
    setReviewBoardOpen(false)
    setReviewTarget(target)
  }, [])

  useEffect(() => {
    const requestId = ++rightContentRequestRef.current
    if (rightContentTimerRef.current) {
      clearTimeout(rightContentTimerRef.current)
      rightContentTimerRef.current = null
    }

    if (!data) {
      setContentLoading(false)
      setRightContent('Loading…')
      return () => {
        if (rightContentRequestRef.current === requestId) {
          rightContentRequestRef.current += 1
        }
      }
    }

    if (pane === 2 && watchedPatch.current?.data === data) {
      loadedContentKeyRef.current = contentKey
      setLoadedContentKey(contentKey)
      setRightContent(watchedPatch.current.patch || '(no changes)')
      setContentLoading(false)
      watchedPatch.current = null
      return
    }
    if (loadedContentKeyRef.current !== contentKey) setRightContent('Loading…')
    setContentLoading(true)
    // Debounce keeps rapid navigation (j/k) from spawning a git process per
    // keystroke — costly on Windows where process creation is slow.
    rightContentTimerRef.current = setTimeout(() => {
      const activeRequestId = rightContentRequestRef.current
      void (async () => {
        const content =
          pane === 2
            ? (await fetchGitReviewStream(repoCwd, runGitCommand, diffSource, data.status)) || '(no changes)'
            : pane === 0 && diffSource.kind !== 'working'
              ? (await fetchSourceDiff(repoCwd, runGitCommand, diffSource)) || '(no changes)'
              : await fetchGitPaneContent({ cwd: repoCwd, runGit: runGitCommand, data, pane, selectedFilePath: null, branchIndex, commitIndex })

        if (rightContentRequestRef.current !== activeRequestId) return
        loadedContentKeyRef.current = contentKey
        setLoadedContentKey(contentKey)
        setRightContent(content)
        setContentLoading(false)
      })().catch(() => {
        if (rightContentRequestRef.current !== activeRequestId) return
        setContentLoading(false)
      })
    }, 180)

    return () => {
      if (rightContentTimerRef.current) {
        clearTimeout(rightContentTimerRef.current)
        rightContentTimerRef.current = null
      }
      if (rightContentRequestRef.current === requestId) {
        rightContentRequestRef.current += 1
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sourceKey is diffSource's identity
  }, [branchIndex, commitIndex, data, pane, repoCwd, sourceKey, contentKey])

  // Derive the Pierre appearance (dark/light) from the theme's bg luminance.
  const pierreAppearance = useMemo(() => diffAppearance(theme), [theme.bg])

  // New comparisons reset selection; file-tree jumps keep notes attached to their source rows.
  useEffect(() => {
    setDiffCursorRow(0)
    setDiffSelectionAnchorRow(null)
    setDraftNote(null)
    setHoveredDiffRowKey(null)
  }, [pane, sourceKey])

  // Clear hover badge when the terminal loses focus (matches hunk's behaviour).
  useEffect(() => {
    const clear = () => setHoveredDiffRowKey(null)
    renderer.on('blur', clear)
    return () => {
      renderer.off('blur', clear)
      if (hoverIdleTimeoutRef.current) clearTimeout(hoverIdleTimeoutRef.current)
    }
  }, [renderer])

  // Show the [+] badge on a diff row for 2 seconds of idle hover (same as hunk).
  const activateDiffHover = useCallback((rowKey: string) => {
    if (hoverIdleTimeoutRef.current) clearTimeout(hoverIdleTimeoutRef.current)
    setHoveredDiffRowKey(rowKey)
    hoverIdleTimeoutRef.current = setTimeout(() => {
      setHoveredDiffRowKey(null)
      hoverIdleTimeoutRef.current = null
    }, 2000)
  }, [])

  const closeSourceMenu = useCallback(() => {
    sourceMenuOpenRef.current = false
    setSourceMenuOpen(false)
  }, [])

  // Dimensions
  // Docked the panel already reserves its own margins, so the popover fills the
  // box it is given; floating it insets by the scrim's 2-cell gutter.
  const frame = popoverFrameCells(docked)
  const popW = docked ? width : width - 4
  const popH = docked ? height : height - 4
  const defaultLeftW = Math.min(LEFT_PANE_DEFAULT_MAX_WIDTH, Math.floor(popW * 0.28))
  const minLeftW = Math.min(LEFT_PANE_MIN_WIDTH, Math.max(defaultLeftW, popW - LEFT_PANE_RIGHT_MIN_WIDTH - 4))
  const maxLeftW = Math.max(defaultLeftW, Math.min(Math.floor(popW * LEFT_PANE_EXPANDED_RATIO), popW - LEFT_PANE_RIGHT_MIN_WIDTH - 4))
  const leftPaneHidden = leftPaneMode === 'hidden'
  const leftPaneExpanded = leftPaneMode === 'expanded'
  const leftW = leftPaneHidden ? 0 : Math.max(minLeftW, Math.min(leftPaneWidth, maxLeftW))
  const dividerW = leftPaneHidden ? 0 : 1
  // The right pane takes whatever the left pane and dividers leave. Clamping it
  // up to LEFT_PANE_RIGHT_MIN_WIDTH would overflow a panel narrower than the two
  // minimums combined — the left pane already shrinks first (minLeftW), so once
  // it is at its floor the only honest answer is the remaining width.
  const rightW = Math.max(8, popW - leftW - dividerW - frame)
  const popTop = Math.floor((height - popH) / 2)
  const popLeft = Math.floor((width - popW) / 2)

  const leftInnerH = popH - frame
  const statusH = embedded ? 0 : 4
  const branchesH = Math.max(3, Math.min(6, (data?.branches.length ?? 0) + 2))
  // Files: grow with content up to 60 % of the left panel, with a scrollbox inside.
  // Commits gets whatever is left via flexGrow.
  const fileTreeMaxH = Math.max(4, Math.floor((leftInnerH - statusH - branchesH) * 0.6))
  const fileTreeH = embedded ? leftInnerH : Math.min(Math.max(3, visibleNodes.length + 2), fileTreeMaxH)
  // Commits gets the remaining height after Status + Files + Branches (minus 3 section borders).
  const commitsH = Math.max(4, leftInnerH - statusH - fileTreeH - branchesH - 3)
  // Estimate remaining rows for Commits (used for manual slicing while Commits lacks scrollbox).
  const rightH = popH - frame
  const diffLayout = resolveDiffLayout(diffLayoutMode, rightW)
  // View controls and review actions share one row when both fit; stacking
  // them cost a row of diff on every terminal wide enough not to need it.
  const diffBarsShareRow = fileDiffMode === 'viewer' && rightW >= DIFF_CONTROLS_WIDTH + DIFF_REVIEW_ACTIONS_MIN_WIDTH
  const diffViewportHeight = Math.max(1, rightH - (pane === 2 ? (fileDiffMode === 'viewer' ? (diffBarsShareRow ? 3 : 4) : 3) : 1))

  function navigateTreeCursor(next: number | ((index: number) => number)) {
    const index = typeof next === 'function' ? next(treeCursor) : next
    setTreeCursor(index)
    const node = visibleNodes[index]
    if (node?.kind === 'file') {
      setJumpFilePath(node.path)
      setFileJumpRevision((value) => value + 1)
    }
  }
  useEffect(() => {
    setTreeCursor((index) => Math.min(index, Math.max(0, visibleNodes.length - 1)))
  }, [visibleNodes.length])

  function revealDiffRow(index: number) {
    const scroll = diffScrollRef.current
    const row = geometryRef.current.row(index)
    if (!scroll || !row) return
    const top = revealDiffScrollTop(row.top, row.height, scroll.scrollTop, scroll.viewport.height)
    if (top !== scroll.scrollTop) scroll.scrollTo(Math.min(top, Math.max(0, geometryRef.current.total - scroll.viewport.height)))
  }

  const handleKey = useCallback(
    (key: GitKeyEvent) => {
      if (helpOpen) {
        if (key.name === 'escape' || key.sequence === '?') setHelpOpen(false)
        else if (key.name === 'down' || key.sequence === 'j') helpScroll.current?.scrollBy(1)
        else if (key.name === 'up' || key.sequence === 'k') helpScroll.current?.scrollBy(-1)
        else if (key.name === 'pagedown') helpScroll.current?.scrollBy(10)
        else if (key.name === 'pageup') helpScroll.current?.scrollBy(-10)
        return
      }
      if (reviewBoardOpen) {
        boardKeyRef.current(key)
        return
      }
      if (askSpan) {
        const choice = SELECTION_ASK_INTENTS.find((entry) => entry.key === key.sequence)
        if (choice && onAskAgent) onAskAgent({ ...askSpan, intent: choice.intent })
        if (choice || key.name === 'escape') setAskSpan(null)
        return
      }
      if (key.sequence === 'R' && !draftNote && !filterEditingRef.current) {
        setReviewBoardOpen(true)
        return
      }
      // While a draft note is open, all keyboard input goes to the note editor.
      if (draftNote !== null) {
        if (key.name === 'escape') {
          setDraftNote(null)
          return
        }
        if ((key.ctrl && key.name === 's') || key.name === 'return') {
          const trimmed = draftNote.text.trim()
          setDiffNotes((prev) => {
            const next = new Map(prev)
            if (trimmed) next.set(draftNote.rowKey, { filePath: draftNote.filePath, range: draftNote.range, text: trimmed })
            else next.delete(draftNote.rowKey)
            return next
          })
          setDraftNote(null)
          return
        }
        if (key.name === 'backspace' || key.name === 'delete') {
          setDraftNote((d) => (d ? { ...d, text: d.text.slice(0, -1) } : null))
          return
        }
        if (key.sequence && key.sequence.length === 1 && !key.ctrl) {
          setDraftNote((d) => (d ? { ...d, text: d.text + key.sequence } : null))
          return
        }
        return
      }

      if (filterEditingRef.current) {
        if (key.name === 'escape') {
          setFileFilter('')
          closeFileFilter()
          return
        }
        if (key.name === 'return' || key.name === 'tab') {
          closeFileFilter()
          return
        }
        if (key.name === 'backspace') {
          setFileFilter((value) => Array.from(value).slice(0, -1).join(''))
          return
        }
        if (key.ctrl && key.name === 'u') {
          setFileFilter('')
          return
        }
        if (!key.ctrl && key.sequence && !/[\x00-\x1f\x7f]/.test(key.sequence)) setFileFilter((value) => value + key.sequence)
        return
      }
      if (!sourceMenuOpenRef.current && reviewSearchEditingRef.current && reviewActionKeyRef.current(key)) return
      if (key.sequence === '?') {
        setHelpOpen(true)
        return
      }
      if (key.sequence === '/' && pane === 2) {
        openFileFilter()
        return
      }
      if (pane === 2) {
        if (key.sequence === 'z') {
          setWrapDiffLines((value) => !value)
          return
        }
        if (key.sequence === 'T') {
          setDiffTabWidth((value) => (value === 2 ? 4 : value === 4 ? 8 : 2))
          return
        }
        if (key.sequence === 'S') {
          setDiffLayoutMode('auto')
          return
        }
        if (focusSide === 'right' && (key.name === 'h' || key.name === 'left' || key.name === 'l' || key.name === 'right')) {
          const delta = key.name === 'h' || key.name === 'left' ? -8 : 8
          setHorizontalOffset((value) => Math.max(0, Math.min(maxHorizontalOffsetRef.current, value + delta)))
          return
        }
      }

      // The source menu owns the keyboard while it is open, or its j/k would
      // also move the file cursor underneath it.
      if (sourceMenuOpenRef.current) {
        if (key.name === 'escape' || key.sequence === 't') {
          closeSourceMenu()
          return
        }
        // Moved through the ref rather than a state updater: an updater can be
        // replayed from the base state on a later render, and one that also
        // writes the ref would then count the same keypress twice.
        if (key.name === 'down' || key.sequence === 'j') {
          sourceMenuCursorRef.current = Math.min(sourceMenuCursorRef.current + 1, sourceMenuItems.length - 1)
          setSourceMenuCursor(sourceMenuCursorRef.current)
          return
        }
        if (key.name === 'up' || key.sequence === 'k') {
          sourceMenuCursorRef.current = Math.max(sourceMenuCursorRef.current - 1, 0)
          setSourceMenuCursor(sourceMenuCursorRef.current)
          return
        }
        if (key.name === 'return') {
          const picked = sourceMenuItems[sourceMenuCursorRef.current]
          // The tree cursor is repositioned onto the first file by the effect
          // that runs when the new change set loads, so nothing to reset here.
          if (picked) setSourceSelection(picked.selection)
          closeSourceMenu()
          return
        }
        return
      }

      if (reviewActionKeyRef.current(key)) return
      if (key.sequence === 'g' && onWorkspace) {
        onWorkspace()
        return
      }

      if (key.name === 'escape') {
        if (pane === 4 && commitRangeAnchorIndex !== null) {
          setCommitRangeAnchorIndex(null)
          return
        }
        clearMouseCellSelection()
        if (fileFilter) {
          setFileFilter('')
          return
        }
        onClose()
        return
      }

      if (key.sequence === 't' && !(embedded && initialSource?.kind === 'commit-range')) {
        const active = Math.max(
          0,
          sourceMenuItems.findIndex((item) => isSameSelection(item.selection, sourceSelection)),
        )
        sourceMenuCursorRef.current = active
        setSourceMenuCursor(active)
        sourceMenuOpenRef.current = true
        setSourceMenuOpen(true)
        return
      }

      if (key.name === 'tab' && key.shift) {
        setFocusSide(leftPaneMode === 'hidden' ? 'right' : 'left')
        return
      }

      if (key.name === 'tab') {
        setFocusSide('right')
        return
      }

      // 1–4 switch left-side sections.
      if (!embedded && key.sequence >= '1' && key.sequence <= '4') {
        setPane(parseInt(key.sequence, 10) as PaneId)
        return
      }

      if (pane === 2 && fileDiffMode === 'viewer' && focusSide === 'right' && (key.name === 'e' || key.name === 'c' || key.name === 'return')) {
        const rows = diffLayout === 'split' ? rightDiffViewRef.current?.splitRows : rightDiffViewRef.current?.rows
        if (rows && (key.name !== 'return' || rows[diffCursorRow]?.contextGap)) {
          const gap = nearestDiffContextGap(rows, diffCursorRow, contextExpansions, key.name === 'c')
          if (gap) {
            setDiffSelectionAnchorRow(null)
            changeContext(gap, key.name === 'c')
          }
        }
        return
      }

      if ((key.sequence === '{' || key.sequence === '}') && pane === 2 && fileDiffMode === 'viewer' && focusSide === 'right') {
        const rows = diffLayout === 'split' ? rightDiffViewRef.current?.splitRows : rightDiffViewRef.current?.rows
        const nextIndex = rows ? nextHunkRowIndex(rows, diffCursorRow, key.sequence === '}' ? 1 : -1, showHunkHeaders) : null
        if (nextIndex != null) {
          setDiffSelectionAnchorRow(null)
          setDiffCursorRow(nextIndex)
          diffScrollRef.current?.scrollTo(geometryRef.current.row(nextIndex)?.top ?? nextIndex)
        }
        return
      }

      if (key.sequence === '[' || key.sequence === ']') {
        if (leftPaneMode === 'hidden') setLeftPaneMode('normal')
        const nextWidth = clampLeftPaneWidth(leftPaneWidth + (key.sequence === ']' ? LEFT_PANE_RESIZE_STEP : -LEFT_PANE_RESIZE_STEP))
        setLeftPaneWidth(nextWidth)
        setLeftPaneMode(nextWidth >= maxLeftW - 1 ? 'expanded' : 'normal')
        return
      }

      if (key.sequence === 'w') {
        if (leftPaneMode === 'hidden') setLeftPaneMode('normal')
        setPresetLeftPaneWidth(leftPaneMode === 'expanded' ? 'normal' : 'expanded')
        return
      }

      if (key.sequence === '-') {
        if (leftPaneMode === 'hidden') {
          setLeftPaneMode('normal')
          setFocusSide('left')
        } else {
          setLeftPaneMode('hidden')
          setFocusSide('right')
        }
        return
      }

      if (key.name === 'j' || key.name === 'down') {
        clearMouseCellSelection()
        const step = velocityScrollStep(scrollVelocityRef.current, 1, key, Math.max(1, Math.min(8, Math.floor((height - 6) / 3))))
        if (focusSide === 'left' && pane === 2) navigateTreeCursor((i) => Math.min(i + step, visibleNodes.length - 1))
        else if (focusSide === 'left' && pane === 3 && data) setBranchIndex((i) => Math.min(i + step, data.branches.length - 1))
        else if (focusSide === 'left' && pane === 4 && data) {
          if (key.shift && commitRangeAnchorIndex === null) setCommitRangeAnchorIndex(commitIndex)
          setCommitIndex((i) => Math.min(i + step, data.commits.length - 1))
        } else {
          const rdv = rightDiffViewRef.current
          const totalRows = pane === 2 && fileDiffMode === 'viewer' ? (diffLayout === 'split' ? (rdv?.splitRows.length ?? 0) : (rdv?.rows.length ?? 0)) : 0
          if (totalRows > 0) {
            const currentIndex = clampNumber(diffCursorRow, 0, totalRows - 1)
            const nextIndex = clampNumber(currentIndex + step, 0, totalRows - 1)
            if (key.shift && pane === 2 && fileDiffMode === 'viewer' && focusSide === 'right') {
              setDiffSelectionAnchorRow((anchor) => anchor ?? currentIndex)
            } else {
              setDiffSelectionAnchorRow(null)
            }
            setDiffCursorRow(nextIndex)
            revealDiffRow(nextIndex)
          } else diffScrollRef.current?.scrollBy(step)
        }
        return
      }
      if (key.name === 'k' || key.name === 'up') {
        clearMouseCellSelection()
        const step = velocityScrollStep(scrollVelocityRef.current, -1, key, Math.max(1, Math.min(8, Math.floor((height - 6) / 3))))
        if (focusSide === 'left' && pane === 2) navigateTreeCursor((i) => Math.max(i - step, 0))
        else if (focusSide === 'left' && pane === 3 && data) setBranchIndex((i) => Math.max(i - step, 0))
        else if (focusSide === 'left' && pane === 4 && data) {
          if (key.shift && commitRangeAnchorIndex === null) setCommitRangeAnchorIndex(commitIndex)
          setCommitIndex((i) => Math.max(i - step, 0))
        } else {
          const rdv = rightDiffViewRef.current
          const totalRows = pane === 2 && fileDiffMode === 'viewer' ? (diffLayout === 'split' ? (rdv?.splitRows.length ?? 0) : (rdv?.rows.length ?? 0)) : 0
          if (totalRows > 0) {
            const currentIndex = clampNumber(diffCursorRow, 0, totalRows - 1)
            const nextIndex = clampNumber(currentIndex - step, 0, totalRows - 1)
            if (key.shift && pane === 2 && fileDiffMode === 'viewer' && focusSide === 'right') {
              setDiffSelectionAnchorRow((anchor) => anchor ?? currentIndex)
            } else {
              setDiffSelectionAnchorRow(null)
            }
            setDiffCursorRow(nextIndex)
            revealDiffRow(nextIndex)
          } else {
            setDiffCursorRow(0)
            setDiffSelectionAnchorRow(null)
          }
          if (totalRows === 0) diffScrollRef.current?.scrollBy(-step)
        }
        return
      }

      // Enter / space: toggle dir expansion
      if ((key.name === 'return' || key.sequence === ' ') && pane === 2 && focusSide === 'left') {
        const node = visibleNodes[treeCursor]
        if (node?.kind === 'dir') {
          setExpandedDirs((prev) => {
            const next = new Set(prev)
            if (next.has(node.path)) {
              for (const p of node.chainPaths) next.delete(p)
            } else {
              for (const p of node.chainPaths) next.add(p)
            }
            return next
          })
        }
        if (node?.kind === 'file') navigateTreeCursor(treeCursor)
        return
      }

      // h / left: collapse expanded dir, or jump to parent dir
      if ((key.name === 'h' || key.name === 'left') && pane === 2 && focusSide === 'left') {
        const node = visibleNodes[treeCursor]
        if (!node) return
        if (node.kind === 'dir' && expandedDirs.has(node.path)) {
          setExpandedDirs((prev) => {
            const next = new Set(prev)
            for (const p of node.chainPaths) next.delete(p)
            return next
          })
        } else if (node.depth > 0) {
          for (let i = treeCursor - 1; i >= 0; i--) {
            const candidate = visibleNodes[i]
            if (candidate?.kind === 'dir' && candidate.depth === node.depth - 1) {
              navigateTreeCursor(i)
              break
            }
          }
        }
        return
      }

      // l / right: expand collapsed dir, or enter first child
      if ((key.name === 'l' || key.name === 'right') && pane === 2 && focusSide === 'left') {
        const node = visibleNodes[treeCursor]
        if (!node) return
        if (node.kind === 'dir' && !expandedDirs.has(node.path)) {
          setExpandedDirs((prev) => {
            const next = new Set(prev)
            for (const p of node.chainPaths) next.add(p)
            return next
          })
        } else if (visibleNodes[treeCursor + 1]) {
          navigateTreeCursor(treeCursor + 1)
        }
        return
      }

      if (key.name === 'd') {
        diffScrollRef.current?.scrollBy(10)
        return
      }
      if (key.name === 'u') {
        diffScrollRef.current?.scrollBy(-10)
        return
      }
      if (key.name === 'r') {
        void refreshGitData()
        void listGitTurnsForMenu(repoCwd, sessionId)
          .then((next) => {
            setTurns(next.turns)
            setTurnsScoped(next.scoped)
          })
          .catch(() => {})
        return
      }
      if (key.sequence === 'W') {
        setWatching((value) => !value)
        return
      }
      if (pane === 4 && focusSide === 'left' && key.sequence === 'v') {
        setCommitRangeAnchorIndex((anchor) => (anchor === null ? commitIndex : null))
        return
      }
      if (pane === 4 && focusSide === 'left' && key.name === 'return' && data) {
        const anchor = commitRangeAnchorIndex ?? commitIndex
        const newer = data.commitGraph[Math.min(anchor, commitIndex)]
        const older = data.commitGraph[Math.max(anchor, commitIndex)]
        if (newer && older) {
          setSourceSelection({ kind: 'commit-range', base: older.parents[0] ?? EMPTY_TREE_SHA, head: newer.sha })
          setPane(2)
          setFocusSide('left')
          setFileDiffMode('viewer')
          setCommitRangeAnchorIndex(null)
        }
        return
      }
      if (key.name === 'v' && pane === 2) {
        setFileDiffMode((mode) => (mode === 'text' ? 'viewer' : 'text'))
        setDiffSelectionAnchorRow(null)
        return
      }
      if (key.sequence === 's' && pane === 2 && fileDiffMode === 'viewer') {
        setDiffLayoutMode(diffLayout === 'stack' ? 'split' : 'stack')
        setDiffSelectionAnchorRow(null)
        return
      }
      if (key.sequence === 'n' && pane === 2 && fileDiffMode === 'viewer') {
        setShowLineNumbers((v) => !v)
        setDiffSelectionAnchorRow(null)
        return
      }
      if (key.sequence === 'm' && pane === 2 && fileDiffMode === 'viewer') {
        setShowHunkHeaders((v) => !v)
        setDiffSelectionAnchorRow(null)
        return
      }
      // a = add/edit note on current diff cursor range
      if (key.sequence === 'a' && pane === 2 && fileDiffMode === 'viewer' && focusSide === 'right') {
        const rdv = rightDiffViewRef.current
        const fp = selectedFilePathRef.current
        const isSplit = diffLayout === 'split'
        const rows = isSplit ? rdv?.splitRows : rdv?.rows
        if (!rows || rows.length === 0) return
        const currentIndex = clampNumber(diffCursorRow, 0, rows.length - 1)
        const span = diffSelectionSpanFromRowRange(fp, rows, diffSelectionAnchorRow ?? currentIndex, currentIndex)
        if (!span) return
        setDraftNote({
          filePath: span.filePath,
          rowKey: span.key,
          range: span.selection,
          lineLabel: span.label,
          text: diffNotes.get(span.key)?.author === 'agent' ? '' : (diffNotes.get(span.key)?.text ?? ''),
        })
        return
      }
      // x = delete note on current diff cursor range
      if (key.sequence === 'x' && pane === 2 && fileDiffMode === 'viewer' && focusSide === 'right') {
        const rdv = rightDiffViewRef.current
        const fp = selectedFilePathRef.current
        const isSplit = diffLayout === 'split'
        const rows = isSplit ? rdv?.splitRows : rdv?.rows
        if (!rows || rows.length === 0) return
        const currentIndex = clampNumber(diffCursorRow, 0, rows.length - 1)
        const span = diffSelectionSpanFromRowRange(fp, rows, diffSelectionAnchorRow ?? currentIndex, currentIndex)
        if (span && diffNotes.has(span.key)) {
          setDiffNotes((prev) => {
            const n = new Map(prev)
            n.delete(span.key)
            return n
          })
        }
        return
      }
      if (key.ctrl && key.name === 'a' && pane === 2 && fileDiffMode === 'viewer' && focusSide === 'right' && onAskAgent) {
        const isSplit = diffLayout === 'split'
        const rows = isSplit ? rightDiffViewRef.current?.splitRows : rightDiffViewRef.current?.rows
        if (!rows || rows.length === 0) return
        const currentIndex = clampNumber(diffCursorRow, 0, rows.length - 1)
        const span = diffSelectionSpanFromRowRange(selectedFilePathRef.current, rows, diffSelectionAnchorRow ?? currentIndex, currentIndex)
        if (!span) return
        setAskSpan({
          filePath: span.filePath,
          startLine: Math.min(span.selection.start, span.selection.end),
          endLine: Math.max(span.selection.start, span.selection.end),
          code: diffSpanText(rows, span.startIndex, span.endIndex),
          isDiff: true,
          origin: `${sourceLabel} ${span.label}`,
        })
        return
      }
      if (key.sequence === 'A' && pane === 2 && fileDiffMode === 'viewer' && focusSide === 'right' && onSendDiffNoteToComposer) {
        const rdv = rightDiffViewRef.current
        const fp = selectedFilePathRef.current
        const isSplit = diffLayout === 'split'
        const rows = isSplit ? rdv?.splitRows : rdv?.rows
        if (!rows || rows.length === 0) return
        const currentIndex = clampNumber(diffCursorRow, 0, rows.length - 1)
        const span = diffSelectionSpanFromRowRange(fp, rows, diffSelectionAnchorRow ?? currentIndex, currentIndex)
        if (!span) return
        const note = diffNotes.get(span.key)
        if (!note) return
        onSendDiffNoteToComposer(
          buildDiffCommentComposerPrompt({
            filePath: note.filePath,
            range: note.range,
            comment: note.text,
            context: reviewFileContext(rightDiffViewRef.current?.rows ?? [], note.filePath),
            source: `Git popover ${span.label}`,
          }),
        )
        return
      }
    },
    [
      helpOpen,
      askSpan,
      onAskAgent,
      sourceLabel,
      reviewBoardOpen,
      setDiffNotes,
      commitIndex,
      commitRangeAnchorIndex,
      data,
      diffCursorRow,
      diffLayout,
      diffNotes,
      diffSelectionAnchorRow,
      draftNote,
      expandedDirs,
      fileDiffMode,
      focusSide,
      height,
      embedded,
      initialSource?.kind,
      leftPaneMode,
      onClose,
      onWorkspace,
      onSendDiffNoteToComposer,
      pane,
      repoCwd,
      rightContent,
      showHunkHeaders,
      treeCursor,
      visibleNodes,
      sourceKey,
      diffSource,
      refreshGitData,
      sessionId,
      sourceMenuItems,
      sourceSelection,
      setDiffNotes,
      contextExpansions,
      changeContext,
      fileFilter,
      openFileFilter,
      closeFileFilter,
    ],
  )

  // Register key handler with parent
  useEffect(() => {
    onKeyHandlerReady(handleKey)
  }, [handleKey, onKeyHandlerReady])

  useEffect(() => {
    if (leftPaneMode === 'hidden' && focusSide === 'left') setFocusSide('right')
  }, [focusSide, leftPaneMode])

  // Diff controls render with the same key-cyan / label-muted convention as the
  // keybinding groups beside them (and the transcript diff strip), instead of a
  // flat muted wall. `syntax` is a status chip (● = highlights loaded), not a
  // fake keybinding.

  function statusColor(x: string, y: string): string {
    if (x === '?' && y === '?') return theme.red // untracked
    // Ahead of the staged check: an unmerged path has a letter in the staged
    // column and would otherwise read as finished work.
    if (isConflictEntry(x, y)) return theme.red
    if (x.trim()) return theme.green // staged change
    if (y === 'M') return theme.amber // unstaged modified
    if (y === 'D') return theme.red // deleted
    return theme.muted
  }

  const baseDiffView = useMemo(() => {
    return pane === 2 ? buildPierreDiffView(rightContent, contentKey, null, pierreAppearance, false, true) : null
  }, [contentKey, pane, pierreAppearance, rightContent])
  const contextDiffView = useMemo(() => (baseDiffView ? applyDiffContext(baseDiffView, contextExpansions) : null), [baseDiffView, contextExpansions])
  const rightDiffView = useMemo(() => {
    if (!contextDiffView || !normalizedFilter) return contextDiffView
    const empty: TuiPierreDiffRow = { key: 'empty-filter', tone: 'meta', text: 'No files match this filter. / to edit, Esc to clear.' }
    const shown = <T extends { filePath?: string }>(rows: T[]) => {
      const kept = rows.filter((row) => row.filePath && fileMatches(row.filePath))
      return kept.length ? kept : [empty as unknown as T]
    }
    return diffViewOf(
      contextDiffView,
      () => shown(contextDiffView.rows),
      () => shown(contextDiffView.splitRows),
    )
  }, [contextDiffView, normalizedFilter, fileMatches])
  const diffLines = useMemo(() => {
    if (pane === 2 && fileDiffMode === 'viewer' && rightDiffView && rightContent !== 'Loading…') return []
    if (pane !== 2 || !normalizedFilter) return rightContent.split('\n')
    const patch = [...(baseDiffView?.patches ?? [])]
      .filter(([path]) => fileMatches(path))
      .map(([, text]) => text)
      .join('\n')
    return (patch || 'No files match this filter. / to edit, Esc to clear.').split('\n')
  }, [baseDiffView, normalizedFilter, pane, rightContent, fileDiffMode, rightDiffView, fileMatches])
  const plainDiffRows = useMemo(() => {
    if (!diffLines.length) return []
    const pathsByHeader = new Map<string, string>()
    for (const [path, patch] of baseDiffView?.patches ?? []) pathsByHeader.set(patch.split('\n', 1)[0]!, path)
    let filePath: string | undefined
    return diffLines.map((text, index): TuiPierreDiffRow => {
      const header = text.startsWith('diff --git ')
      if (header) filePath = pathsByHeader.get(text)
      return { key: `text:${index}`, text, filePath, tone: header ? 'file' : text.startsWith('@@') ? 'hunk' : 'meta' }
    })
  }, [baseDiffView?.patches, diffLines])
  const previousContextView = useRef<{ scope: string; layout: string; rows: Array<TuiPierreDiffRow | TuiPierreSplitRow> } | null>(null)
  useLayoutEffect(() => {
    const rows = (diffLayout === 'split' ? rightDiffView?.splitRows : rightDiffView?.rows) ?? []
    const previous = previousContextView.current
    if (previous?.scope === rightContent && previous.rows !== rows) {
      const byKey = new Map<string, number>()
      rows.forEach((row, index) => {
        for (const key of diffRowKeys(row)) if (!byKey.has(key)) byKey.set(key, index)
      })
      const remap = (index: number) => {
        const oldRow = previous.rows[index]
        if (!oldRow) return index
        for (const key of diffRowKeys(oldRow)) {
          const next = byKey.get(key)
          if (next !== undefined) return next
        }
        const owner = oldRow.expandedGapId ? byKey.get(`gap:${oldRow.expandedGapId}`) : undefined
        return owner ?? Math.min(index, Math.max(0, rows.length - 1))
      }
      setDiffCursorRow(remap)
      setDiffSelectionAnchorRow((index) => (index === null ? null : remap(index)))
    }
    previousContextView.current = { scope: rightContent, layout: diffLayout, rows }
  }, [diffLayout, rightContent, rightDiffView])
  useEffect(() => {
    selectedFilePathRef.current = selectedFilePath
    rightDiffViewRef.current = rightDiffView
  }, [rightDiffView, selectedFilePath])
  // Reading a layout builds it (diffViewOf), so only the one on screen is read.
  const rightDiffRows = (diffLayout === 'split' ? undefined : rightDiffView?.rows) ?? EMPTY_DIFF_ROWS
  const rightSplitRows = (diffLayout === 'split' ? rightDiffView?.splitRows : undefined) ?? EMPTY_SPLIT_ROWS
  const activeDiffRows = diffLayout === 'split' ? rightSplitRows : rightDiffRows
  useEffect(() => {
    const nav = review.navigation
    if (nav && !nav.appliedAt && !draftNote && !reviewSearchEditingRef.current && !filterEditingRef.current) navigateReview(nav.target)
  }, [review.navigation, draftNote, navigateReview])
  useEffect(() => {
    if (!reviewTarget || fileFilter || draftNote) return
    const hunk = review.state.document.hunks.find((item) => item.id === reviewTarget.hunkId)
    const range = reviewTarget.range
    let seen = -1
    const index = activeDiffRows.findIndex((row) => {
      if (row.filePath !== reviewTarget.filePath) return false
      if (hunk && row.tone === 'hunk') return ++seen === hunk.index
      if (hunk) return false
      if (!range) return row.tone === 'file'
      const line =
        range.side === 'deletions'
          ? ((row as TuiPierreDiffRow).oldLine ?? (row as TuiPierreSplitRow).left?.lineNum)
          : ((row as TuiPierreDiffRow).newLine ?? (row as TuiPierreSplitRow).right?.lineNum)
      return line === range.start
    })
    if (index < 0) return
    setDiffCursorRow(index)
    setDiffSelectionAnchorRow(null)
    revealDiffRow(index)
    setReviewTarget(null)
    const nav = review.navigation
    if (nav && !nav.appliedAt) void review.mutate({ type: 'ack', viewId: review.viewId, navigationId: nav.id }).catch(() => {})
  }, [activeDiffRows, reviewTarget, fileFilter, draftNote, review.navigation, review.mutate, review.viewId, review.state.document])
  const diffSelectionCurrentIndex = activeDiffRows.length > 0 ? clampNumber(diffCursorRow, 0, activeDiffRows.length - 1) : 0
  const diffSelectionSpan =
    pane === 2 && fileDiffMode === 'viewer' && activeDiffRows.length > 0
      ? diffSelectionSpanFromRowRange(selectedFilePath, activeDiffRows, diffSelectionAnchorRow ?? diffSelectionCurrentIndex, diffSelectionCurrentIndex)
      : null
  const diffSelectionCurrentSelection = diffSelectionSpan?.selection ?? null
  const diffSelectionStartIndex = diffSelectionSpan?.startIndex ?? diffSelectionCurrentIndex
  const diffSelectionEndIndex = diffSelectionSpan?.endIndex ?? diffSelectionCurrentIndex
  const diffNotesByEndIndex = useMemo(() => {
    const notesByEndIndex = new Map<number, Array<{ key: string; note: DiffNote; label: string; span: DiffSelectionSpan }>>()
    if (pane !== 2 || fileDiffMode !== 'viewer' || activeDiffRows.length === 0) return notesByEndIndex
    for (const [key, note] of diffNotes) {
      const span = diffSelectionSpanFromSelection(note.filePath, activeDiffRows, note.range)
      if (!span) continue
      const list = notesByEndIndex.get(span.endIndex) ?? []
      list.push({ key, note, label: span.label, span })
      notesByEndIndex.set(span.endIndex, list)
    }
    return notesByEndIndex
  }, [activeDiffRows, diffNotes, fileDiffMode, pane])
  const diffDraftSpan = useMemo(() => {
    if (pane !== 2 || fileDiffMode !== 'viewer' || !draftNote || activeDiffRows.length === 0) return null
    return diffSelectionSpanFromSelection(draftNote.filePath, activeDiffRows, draftNote.range)
  }, [activeDiffRows, draftNote, fileDiffMode, pane])

  const rightDiffGutterWidth = useMemo(() => {
    let max = 1
    for (const row of rightDiffRows) max = Math.max(max, row.oldLine ?? 0, row.newLine ?? 0)
    for (const { left, right } of rightSplitRows) max = Math.max(max, left?.lineNum ?? 0, right?.lineNum ?? 0)
    return String(max).length
  }, [rightDiffRows, rightSplitRows])

  // Stack view text column width
  const stackGutterCols = showLineNumbers ? rightDiffGutterWidth * 2 + 2 : 0
  // Always reserve DIFF_BADGE_WIDTH cols for the hover/note badge column.
  const rightDiffTextWidth = Math.max(rightW - stackGutterCols - 3 - DIFF_BADGE_WIDTH - 1, 1)

  // Split view widths
  const splitHalfW = Math.floor((rightW - 2) / 2)
  const splitRightHalfW = rightW - 2 - splitHalfW
  const splitGutterCols = showLineNumbers ? rightDiffGutterWidth + 1 : 0
  const splitIndicatorCols = 3
  const splitLeftTextW = Math.max(splitHalfW - splitGutterCols - splitIndicatorCols, 1)
  const splitRightTextW = Math.max(splitRightHalfW - splitGutterCols - splitIndicatorCols, 1)

  const codeHeights = useMemo(
    () =>
      activeDiffRows.map((row) => {
        if ('left' in row || 'right' in row) {
          const split = row as TuiPierreSplitRow
          return Math.max(
            diffTextHeight(split.left?.text ?? '', splitLeftTextW, diffTabWidth, wrapDiffLines),
            diffTextHeight(split.right?.text ?? '', splitRightTextW, diffTabWidth, wrapDiffLines),
          )
        }
        return row.tone === 'context' || row.tone === 'addition' || row.tone === 'deletion'
          ? diffTextHeight(row.text ?? '', rightDiffTextWidth, diffTabWidth, wrapDiffLines)
          : 1
      }),
    [activeDiffRows, diffTabWidth, rightDiffTextWidth, splitLeftTextW, splitRightTextW, wrapDiffLines],
  )
  const maxHorizontalOffset = useMemo(() => {
    let maximum = 0
    if (pane === 2 && fileDiffMode === 'viewer') {
      for (const row of activeDiffRows) {
        const split = row as TuiPierreSplitRow
        if (split.left || split.right)
          maximum = Math.max(
            maximum,
            diffTextWidth(split.left?.text ?? '', diffTabWidth) - splitLeftTextW,
            diffTextWidth(split.right?.text ?? '', diffTabWidth) - splitRightTextW,
          )
        else if (row.tone === 'context' || row.tone === 'addition' || row.tone === 'deletion')
          maximum = Math.max(maximum, diffTextWidth(row.text ?? '', diffTabWidth) - rightDiffTextWidth)
      }
    } else for (const line of diffLines) maximum = Math.max(maximum, diffTextWidth(line, diffTabWidth) - rightW + 1)
    return Math.max(0, maximum)
  }, [activeDiffRows, diffLines, diffTabWidth, fileDiffMode, pane, rightDiffTextWidth, rightW, splitLeftTextW, splitRightTextW])
  useLayoutEffect(() => {
    maxHorizontalOffsetRef.current = maxHorizontalOffset
  }, [maxHorizontalOffset])
  const visibleHorizontalOffset = Math.min(horizontalOffset, maxHorizontalOffset)

  const geometry = useMemo(
    () =>
      pane === 2 && fileDiffMode === 'viewer' && rightDiffView
        ? buildDiffGeometry(
            activeDiffRows.length,
            (index) =>
              !showHunkHeaders && activeDiffRows[index]!.tone === 'hunk'
                ? 0
                : codeHeights[index]! +
                  (diffDraftSpan?.endIndex === index ? 6 : 0) +
                  (diffNotesByEndIndex.get(index) ?? []).reduce(
                    (height, { key, note }) =>
                      height + (key === draftNote?.rowKey || !note.text ? 0 : 3 + note.text.split('\n').length + (onSendDiffNoteToComposer ? 1 : 0)),
                    0,
                  ),
            (index) => diffRowKeys(activeDiffRows[index]!),
          )
        : buildDiffGeometry(
            diffLines.length,
            (index) => diffTextHeight(diffLines[index]!, rightW - 1, diffTabWidth, wrapDiffLines),
            (index) => {
              const row = pane === 2 ? plainDiffRows[index] : undefined
              return [`text:${index}`, ...(row?.tone === 'file' && row.filePath ? [`${row.filePath}\0file`] : [])]
            },
          ),
    [
      activeDiffRows,
      codeHeights,
      diffTabWidth,
      wrapDiffLines,
      rightW,
      diffDraftSpan,
      diffLines,
      diffNotesByEndIndex,
      draftNote,
      fileDiffMode,
      onSendDiffNoteToComposer,
      pane,
      plainDiffRows,
      rightDiffView,
      showHunkHeaders,
    ],
  )
  const geometryRef = useRef<DiffGeometry>(geometry)
  useLayoutEffect(() => {
    geometryRef.current = geometry
  }, [geometry])
  const window = useDiffViewport(
    diffScrollRef,
    geometry,
    loadedContentKey + ':' + fileDiffMode + ':filter:' + normalizedFilter,
    rightContent !== 'Loading…' && loadedContentKey === contentKey,
    diffViewportHeight,
    pane === 2 && jumpFilePath ? `${jumpFilePath}\0file` : undefined,
    setDiffCursorRow,
    fileJumpRevision,
    loadedContentKey + ':' + fileDiffMode,
  )
  // What is on screen in the diff counts as read (Comprehension debt), rows wholly inside the viewport only.
  useDiffSeen(
    fileDiffMode === 'viewer' && rightDiffView ? activeDiffRows : plainDiffRows,
    geometry,
    window.top,
    diffViewportHeight,
    repoCwd,
    visible && pane === 2 && rightContent !== 'Loading…' && loadedContentKey === contentKey,
  )
  const reviewActions = useGitDiffReviewActions({
    rows: activeDiffRows,
    geometry,
    scrollRef: diffScrollRef,
    cursor: diffSelectionCurrentIndex,
    anchor: diffSelectionAnchorRow,
    enabled: pane === 2 && fileDiffMode === 'viewer',
    scope: noteScope,
    keyRef: reviewActionKeyRef,
    onCursor: selectSearchRow,
    onFocus: focusDiff,
    onOffset: setHorizontalOffset,
    onClipboardWrite,
    cellSelection: mouseCellSelection,
    onClearCellSelection: () => {
      mouseCellSelectionRef.current = null
      setMouseCellSelection(null)
    },
    wrap: wrapDiffLines,
    columns: diffLayout === 'split' ? Math.min(splitLeftTextW, splitRightTextW) : rightDiffTextWidth,
    tabWidth: diffTabWidth,
  })
  useLayoutEffect(() => {
    reviewSearchEditingRef.current = reviewActions.editing
  }, [reviewActions.editing])
  const captureReviewKeys = Boolean(
    helpOpen || askSpan || reviewBoardOpen || draftNote || filterEditing || fileFilter || reviewActions.editing || reviewActions.query || sourceMenuOpen,
  )
  useLayoutEffect(() => {
    onKeyCaptureChange?.(captureReviewKeys)
    return () => onKeyCaptureChange?.(false)
  }, [captureReviewKeys, onKeyCaptureChange])
  const diffHighlights = useDiffHighlights(
    baseDiffView?.files,
    activeDiffRows,
    window.start,
    window.end,
    pierreAppearance,
    pane === 2 && fileDiffMode === 'viewer',
  )
  const progressAt = useMemo(
    () => buildDiffProgress(fileDiffMode === 'viewer' ? activeDiffRows : plainDiffRows, rightDiffView?.files?.map(diffDisplayPath)),
    [fileDiffMode, activeDiffRows, plainDiffRows, rightDiffView?.files],
  )
  const diffProgress = useMemo(() => progressAt(diffRowAt(geometry, window.top)), [geometry, progressAt, window.top])
  // The file list follows the diff cursor while it is on screen, and the top of the viewport otherwise
  // (the wheel scrolls without moving it). Following only the top left the list a file behind as the
  // cursor walked into the next file, which is only scrolled into view near the bottom.
  const cursorGeometryRow = focusSide === 'right' && fileDiffMode === 'viewer' ? geometry.row(diffCursorRow) : undefined
  const followRow =
    cursorGeometryRow && cursorGeometryRow.top + cursorGeometryRow.height > window.top && cursorGeometryRow.top < window.top + diffViewportHeight
      ? diffCursorRow
      : diffRowAt(geometry, window.top)
  const followFilePath = useMemo(() => progressAt(followRow)?.filePath, [progressAt, followRow])
  const syncedViewportFile = useRef<string | null>(null)
  useEffect(() => {
    if (!visible || pane !== 2 || loadedContentKey !== contentKey) {
      syncedViewportFile.current = null
      return
    }
    const path = followFilePath
    if (!path || !data) return
    const identity = JSON.stringify([loadedContentKey, fileDiffMode, normalizedFilter, path])
    if (syncedViewportFile.current === identity) return
    if (!filteredTree.paths.includes(path)) return
    const expanded = new Set(expandedDirs)
    for (const directory of allDirPaths([{ x: ' ', y: 'M', path }])) expanded.add(directory)
    const nodes = expanded.size === expandedDirs.size ? visibleNodes : filteredTree.visibleNodes(expanded)
    const index = nodes.findIndex((node) => node.kind === 'file' && node.path === path)
    if (index < 0) return
    syncedViewportFile.current = identity
    if (expanded.size !== expandedDirs.size) setExpandedDirs(expanded)
    // Scroll-follow is passive: only explicit tree navigation changes the diff's jump target.
    setTreeCursor(index)
  }, [visible, pane, fileDiffMode, loadedContentKey, contentKey, followFilePath, normalizedFilter, data, expandedDirs, visibleNodes, filteredTree])
  function clampLeftPaneWidth(nextWidth: number): number {
    return Math.max(minLeftW, Math.min(nextWidth, maxLeftW))
  }

  function setPresetLeftPaneWidth(mode: Exclude<LeftPaneMode, 'hidden'>) {
    setLeftPaneMode(mode)
    setLeftPaneWidth(clampLeftPaneWidth(mode === 'expanded' ? maxLeftW : defaultLeftW))
    setFocusSide('left')
  }

  function diffMouseCell(event: MouseEvent, rowIndex: number, side: 'old' | 'new' | undefined): DiffCellSelection | null {
    const scroll = diffScrollRef.current
    if (!scroll) return null
    const localX = event.x - scroll.x
    const split = diffLayout === 'split'
    const sideWidth = split ? (localX < splitHalfW ? splitHalfW : splitRightHalfW) : rightW
    const sideStart = split && localX >= splitHalfW ? splitHalfW + 1 : 0
    const gutter = split ? (showLineNumbers ? rightDiffGutterWidth + 1 : 0) + 3 : stackGutterCols + 3
    const selectedSide: 'old' | 'new' = side ?? ((activeDiffRows[rowIndex] as TuiPierreDiffRow | undefined)?.newLine != null ? 'new' : 'old')
    const column = Math.max(0, Math.min(sideWidth - gutter - 1, localX - sideStart - gutter)) + visibleHorizontalOffset
    return { startRow: rowIndex, startColumn: column, endRow: rowIndex, endColumn: column + 1, side: selectedSide }
  }

  function beginDiffMouseSelection(event: MouseEvent, rowIndex: number, side?: 'old' | 'new') {
    if (event.button !== 0) return
    event.stopPropagation()
    setFocusSide('right')
    const selection = diffMouseCell(event, rowIndex, side)
    mouseCellSelectionRef.current = selection
    setMouseCellSelection(selection)
    if (event.modifiers.shift) {
      setDiffSelectionAnchorRow((anchor) => anchor ?? diffSelectionCurrentIndex)
    } else {
      setDiffSelectionAnchorRow(rowIndex)
    }
    setDiffCursorRow(rowIndex)
  }

  function clearMouseCellSelection() {
    mouseCellSelectionRef.current = null
    setMouseCellSelection(null)
  }

  function updateDiffMouseSelection(event: MouseEvent, rowIndex: number, side?: 'old' | 'new') {
    if (event.button !== 0 || (!event.isDragging && event.type !== 'drag')) return
    event.stopPropagation()
    setFocusSide('right')
    const start = mouseCellSelectionRef.current
    if (start) {
      const point = diffMouseCell(event, rowIndex, side)
      if (point) {
        const next = { ...start, endRow: point.endRow, endColumn: point.endColumn, side: point.side }
        mouseCellSelectionRef.current = next
        setMouseCellSelection(next)
      }
    }
    setDiffCursorRow(rowIndex)
  }

  function sendDiffNoteToComposer(note: DiffNote, label: string) {
    if (!onSendDiffNoteToComposer) return
    onSendDiffNoteToComposer(
      buildDiffCommentComposerPrompt({
        filePath: note.filePath,
        range: note.range,
        comment: note.text,
        context: reviewFileContext(rightDiffViewRef.current?.rows ?? [], note.filePath),
        source: `Git popover ${label}`,
      }),
    )
  }

  function activateMousePane(event: MouseEvent, nextPane: PaneId) {
    if (event.button !== 0) return
    event.stopPropagation()
    setPane(nextPane)
    setFocusSide('left')
  }

  return (
    <box
      {...popoverRootProps(docked, { top: popTop, left: popLeft, width: popW, height: popH }, zIndex)}
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border2 })}
      backgroundColor={theme.surface}
      flexDirection="row"
      title={
        docked
          ? undefined
          : review.error
            ? ` Review: ${fitTerminalText(review.error, Math.max(popW - 14, 8))} `
            : scopeLabel
              ? ` Git · ${fitTerminalText(scopeLabel, Math.max(popW - 10, 8))} `
              : ' Git '
      }
      titleColor={theme.cyan}
      titleAlignment="left"
    >
      {helpOpen ? (
        <ShortcutHelp
          title="Git review shortcuts"
          groups={REVIEW_HELP}
          theme={theme}
          width={popW - frame}
          height={popH - frame}
          scrollRef={helpScroll}
          onClose={() => setHelpOpen(false)}
        />
      ) : null}
      {!docked && onDetach ? <PopoverDetachButton theme={theme} onPress={onDetach} /> : null}
      {reviewBoardOpen ? (
        <ReviewBoard
          review={review}
          theme={theme}
          width={popW - frame}
          height={popH - frame}
          keyRef={boardKeyRef}
          onClose={() => setReviewBoardOpen(false)}
          onNavigate={navigateReview}
        />
      ) : null}
      {onWorkspace && !embedded ? (
        <box
          position="absolute"
          top={0}
          right={3}
          zIndex={1}
          onMouseDown={(event) => {
            event.stopPropagation()
            onWorkspace()
          }}
        >
          <text fg={theme.cyan}>[g Git workspace]</text>
        </box>
      ) : null}
      {/* ── Left column ─────────────────────────────────── */}
      {!leftPaneHidden ? (
        <box width={leftW} flexDirection="column" border={['right']} borderStyle="single" borderColor={theme.border}>
          {/* [1] Status */}
          {!embedded ? (
            <box
              height={statusH}
              flexDirection="column"
              border={['bottom']}
              borderStyle="single"
              borderColor={pane === 1 ? theme.border2 : theme.border}
              backgroundColor={pane === 1 ? theme.surface2 : theme.surface}
              onMouseUp={(event) => activateMousePane(event, 1)}
            >
              <box paddingX={1} width={leftW - 2} flexDirection="row" backgroundColor={pane === 1 ? theme.cyan : 'transparent'}>
                <text fg={pane === 1 ? theme.surface : theme.muted}>[1] Status</text>
              </box>
              <box paddingX={1} flexDirection="row" width={leftW - 2} height={1} overflow="hidden">
                <text fg={theme.text} wrapMode="none">
                  {loading
                    ? 'loading…'
                    : data
                      ? `${icons.nerd ? `${icons.icon('branch', '')} ` : ''}${data.branch}${data.upstream ? `  ${[data.ahead ? `${icons.g('↑')}${data.ahead}` : '', data.behind ? `${icons.g('↓')}${data.behind}` : ''].join('') || icons.g('≡')}` : ''}`
                      : '…'}
                </text>
                {!loading && operationNotice ? <text fg={theme.red} wrapMode="none">{`  ${operationNotice}`}</text> : null}
              </box>
              <box paddingX={1} flexDirection="row">
                <text fg={sourceSelection.kind === 'working' ? theme.muted : theme.cyan} wrapMode="none">
                  {fitTerminalText(`${icons.nerd ? icons.icon('diff', '◇') : '◇'} ${sourceLabel}`, Math.max(leftW - 3, 6))}
                </text>
              </box>
            </box>
          ) : null}

          {/* [2] Files — tree view (scrollbox so large lists scroll naturally) */}
          <box
            height={fileTreeH}
            flexDirection="column"
            border={['bottom']}
            borderStyle="single"
            borderColor={pane === 2 ? theme.border2 : theme.border}
            backgroundColor={pane === 2 ? theme.surface2 : theme.surface}
          >
            <box
              paddingX={1}
              width={leftW - 2}
              flexDirection="row"
              backgroundColor={pane === 2 ? theme.cyan : 'transparent'}
              onMouseUp={(event) => activateMousePane(event, 2)}
            >
              <text fg={pane === 2 ? theme.surface : theme.muted}>[2] Files</text>
              {pane === 2 && fileCount > 0 ? (
                <box flexGrow={1}>
                  <text fg={pane === 2 ? theme.surface2 : theme.dim}>{`  ${filePosition}/${fileCount}`}</text>
                </box>
              ) : null}
            </box>
            {filterEditing || fileFilter ? (
              <box height={1} paddingX={1} onMouseUp={openFileFilter}>
                <text fg={theme.cyan} wrapMode="none">
                  {fitTerminalText(`${icons.nerd ? icons.icon('filter', '/') : '/'} ${fileFilter}${filterEditing ? '▌' : ''}`, leftW - 4)}
                </text>
              </box>
            ) : null}
            <scrollbox
              id="git-review-files"
              ref={fileTreeScrollRef}
              flexGrow={1}
              scrollY
              scrollbarOptions={{ trackOptions: { foregroundColor: theme.muted, backgroundColor: theme.surface2 } }}
            >
              <WindowedRows rows={visibleNodes} height={fileTreeH} scrollRef={fileTreeScrollRef}>
                {(node, i) => {
                  const isCursor = i === treeCursor && pane === 2
                  const indent = '  '.repeat(node.depth)
                  let label: string
                  let labelColor: string
                  if (node.kind === 'dir') {
                    label = `${indent}${icons.tree(node.expanded)} ${icons.file(node.name, 'dir', node.expanded)}${node.name}`
                    labelColor = isCursor ? theme.text : theme.muted
                  } else {
                    // A conflict keeps both letters: `UU`, `AA` and `DU` are different jobs.
                    const flags = isConflictEntry(node.x, node.y) ? node.x + node.y : node.x.trim() || node.y.trim() ? node.x.trim() || node.y : '??'
                    const origin = node.previousPath ? ` ← ${renameOriginLabel(node.previousPath, node.path)}` : ''
                    label = `${indent}${isConflictEntry(node.x, node.y) ? flags : icons.status(flags)} ${icons.file(node.name)}${node.name}${origin}`
                    labelColor = isCursor ? theme.text : statusColor(node.x, node.y)
                  }
                  return (
                    <box
                      key={node.path}
                      height={1}
                      flexShrink={0}
                      width={Math.max(0, leftW - 3)}
                      paddingX={1}
                      flexDirection="row"
                      backgroundColor={isCursor ? theme.surface3 : 'transparent'}
                      onMouseUp={(event) => {
                        if (event.button !== 0) return
                        event.stopPropagation()
                        setPane(2)
                        setFocusSide('left')
                        navigateTreeCursor(i)
                        if (node.kind === 'dir') {
                          setExpandedDirs((prev) => {
                            const next = new Set(prev)
                            const expanded = node.chainPaths.some((path) => next.has(path))
                            for (const path of node.chainPaths) {
                              if (expanded) next.delete(path)
                              else next.add(path)
                            }
                            return next
                          })
                        }
                      }}
                    >
                      <SpanText fg={labelColor} wrapMode="none">
                        <span fg={theme.cyan}>{isCursor ? '▎' : ' '}</span>
                        {label}
                      </SpanText>
                    </box>
                  )
                }}
              </WindowedRows>
              {!data || data.status.length === 0 ? (
                <box paddingX={1}>
                  <text fg={theme.dim}>clean</text>
                </box>
              ) : null}
            </scrollbox>
          </box>

          {/* [3] Branches */}
          {!embedded ? (
            <>
              <box
                height={branchesH}
                flexDirection="column"
                border={['bottom']}
                borderStyle="single"
                borderColor={pane === 3 ? theme.border2 : theme.border}
                backgroundColor={pane === 3 ? theme.surface2 : theme.surface}
              >
                <box
                  paddingX={1}
                  width={leftW - 2}
                  backgroundColor={pane === 3 ? theme.cyan : 'transparent'}
                  onMouseUp={(event) => activateMousePane(event, 3)}
                >
                  <text fg={pane === 3 ? theme.surface : theme.muted}>[3] Branches</text>
                </box>
                <scrollbox
                  ref={branchesScrollRef}
                  flexGrow={1}
                  scrollY
                  scrollbarOptions={{ trackOptions: { foregroundColor: theme.muted, backgroundColor: theme.surface2 } }}
                >
                  {(data?.branches ?? []).map((b, i) => {
                    const isCurrent = b === data?.branch
                    const isSel = i === branchIndex && pane === 3
                    return (
                      <box
                        key={b}
                        paddingX={1}
                        flexDirection="row"
                        backgroundColor={isSel ? theme.surface3 : 'transparent'}
                        onMouseUp={(event) => {
                          if (event.button !== 0) return
                          event.stopPropagation()
                          setPane(3)
                          setFocusSide('left')
                          setBranchIndex(i)
                        }}
                      >
                        <text fg={theme.cyan} wrapMode="none">
                          {isSel ? '▎' : ' '}
                        </text>
                        <text fg={isCurrent ? theme.green : isSel ? theme.text : theme.muted} wrapMode="none">
                          {isCurrent ? `* ${b}` : `  ${b}`}
                        </text>
                      </box>
                    )
                  })}
                </scrollbox>
              </box>

              {/* [4] Commits */}
              <box height={commitsH} flexDirection="column" backgroundColor={pane === 4 ? theme.surface2 : theme.surface}>
                <box
                  paddingX={1}
                  width={leftW - 2}
                  backgroundColor={pane === 4 ? theme.cyan : 'transparent'}
                  onMouseUp={(event) => activateMousePane(event, 4)}
                >
                  <text fg={pane === 4 ? theme.surface : theme.muted}>
                    {`[4] Commits${watching ? ' · LIVE' : ''}${pane === 4 ? ' · v range · ⇧j/k · ⏎' : ''}`}
                  </text>
                </box>
                <scrollbox
                  ref={commitsScrollRef}
                  flexGrow={1}
                  scrollY
                  scrollbarOptions={{ trackOptions: { foregroundColor: theme.muted, backgroundColor: theme.surface2 } }}
                >
                  {(data?.commits ?? []).map((c, i) => {
                    const isSel = i === commitIndex && pane === 4
                    const spaceIdx = c.indexOf(' ')
                    const hash = spaceIdx > 0 ? c.slice(0, spaceIdx) : c
                    const msg = spaceIdx > 0 ? c.slice(spaceIdx + 1) : ''
                    const graph = data?.commitGraph[i]
                    const inRange =
                      commitRangeAnchorIndex !== null &&
                      i >= Math.min(commitRangeAnchorIndex, commitIndex) &&
                      i <= Math.max(commitRangeAnchorIndex, commitIndex)
                    return (
                      <box
                        key={c}
                        paddingX={1}
                        flexDirection="row"
                        backgroundColor={inRange ? theme.surface3 : 'transparent'}
                        onMouseUp={(event) => {
                          if (event.button !== 0) return
                          event.stopPropagation()
                          setPane(4)
                          setFocusSide('left')
                          setCommitIndex(i)
                        }}
                      >
                        <text fg={isSel ? theme.cyan : theme.muted} wrapMode="none">
                          {isSel ? '▎' : ' '}
                        </text>
                        <text fg={inRange ? theme.green : theme.cyan} wrapMode="none">{`${graph?.graph || '*'} `}</text>
                        <text fg={theme.amber} wrapMode="none">
                          {hash}{' '}
                        </text>
                        <text fg={isSel ? theme.text : theme.dim} wrapMode="none">
                          {msg.slice(0, leftW - hash.length - 6)}
                        </text>
                      </box>
                    )
                  })}
                </scrollbox>
              </box>
            </>
          ) : null}
        </box>
      ) : null}

      {!leftPaneHidden ? (
        <GitDivider
          id="git-review-divider"
          vertical
          width={1}
          height={popH - frame}
          size={leftW}
          theme={theme}
          onResize={(value) => {
            setLeftPaneMode('normal')
            setLeftPaneWidth(clampLeftPaneWidth(value))
          }}
        />
      ) : null}

      {/* ── Right column ────────────────────────────────── */}
      <box flexGrow={1} flexDirection="column">
        <box height={1} flexShrink={0} paddingX={1} flexDirection="row" width={rightW} backgroundColor={theme.surface2}>
          <box flexGrow={1} minWidth={0} overflow="hidden">
            <text fg={theme.muted} wrapMode="none">{`${PANE_TITLES[pane]} · ${focusSide === 'right' ? 'diff focused' : 'files focused'}`}</text>
          </box>
          {pane === 2 && rightW >= 30 ? (
            <box
              flexShrink={0}
              onMouseUp={(event) => {
                if (event.button === 0) {
                  event.stopPropagation()
                  setFileDiffMode((value) => (value === 'viewer' ? 'text' : 'viewer'))
                }
              }}
            >
              <text fg={theme.cyan} wrapMode="none">{`[v ${fileDiffMode === 'viewer' ? 'Plain' : 'Parsed'}] `}</text>
            </box>
          ) : null}
          {rightW >= 58 && pane === 2 ? (
            <box
              flexShrink={0}
              onMouseUp={(event) => {
                if (event.button === 0) {
                  event.stopPropagation()
                  setReviewBoardOpen(true)
                }
              }}
            >
              <text fg={theme.cyan} wrapMode="none">
                [R Checklist]{' '}
              </text>
            </box>
          ) : null}
          <box
            flexShrink={0}
            onMouseUp={(event) => {
              if (event.button === 0) {
                event.stopPropagation()
                setHelpOpen(true)
              }
            }}
          >
            <text fg={theme.cyan} wrapMode="none">
              [? Help]
            </text>
          </box>
        </box>
        <box flexDirection={diffBarsShareRow ? 'row' : 'column'} flexShrink={0} width={rightW}>
          {pane === 2 ? (
            <DiffViewControls
              width={diffBarsShareRow ? DIFF_CONTROLS_WIDTH : rightW}
              theme={theme}
              mode={diffLayoutMode}
              layout={diffLayout}
              wrap={wrapDiffLines}
              tabWidth={diffTabWidth}
              offset={visibleHorizontalOffset}
              onLayout={() => setDiffLayoutMode((mode) => (mode === 'auto' ? 'stack' : mode === 'stack' ? 'split' : 'auto'))}
              onWrap={() => setWrapDiffLines((value) => !value)}
              onTabs={() => setDiffTabWidth((value) => (value === 2 ? 4 : value === 4 ? 8 : 2))}
              onPan={(delta) => setHorizontalOffset((value) => Math.max(0, Math.min(maxHorizontalOffset, value + delta)))}
              onFilter={openFileFilter}
            />
          ) : null}
          {pane === 2 && fileDiffMode === 'viewer' ? (
            <DiffReviewActionsBar
              theme={theme}
              width={diffBarsShareRow ? rightW - DIFF_CONTROLS_WIDTH : rightW}
              {...reviewActions}
              prompt={
                askSpan
                  ? `ask ${askSpan.filePath.split('/').pop()} L${askSpan.startLine}${askSpan.endLine !== askSpan.startLine ? `-${askSpan.endLine}` : ''}: ${ASK_MENU_TEXT} · esc`
                  : null
              }
              onSearch={() => {
                if (!draftNote && !filterEditing) reviewActions.openSearch()
              }}
              onNext={reviewActions.next}
              onCopy={(side) => {
                if (!draftNote) void reviewActions.copy(side)
              }}
            />
          ) : null}
        </box>
        {pane === 2 ? <DiffStickyHeader width={rightW} theme={theme} progress={diffProgress} /> : null}
        <scrollbox
          id="git-diff-scroll"
          ref={diffScrollRef}
          width={rightW}
          height={diffViewportHeight}
          backgroundColor={theme.surface}
          scrollY
          scrollbarOptions={{ trackOptions: { foregroundColor: theme.muted, backgroundColor: theme.surface2 } }}
          onMouseScroll={(event) => {
            const direction = event.scroll?.direction === 'up' ? -1 : event.scroll?.direction === 'down' ? 1 : 0
            if (direction === 0) return
            event.preventDefault()
            event.stopPropagation()
            setFocusSide('right')
            const amount = Math.max(2, Math.min(Math.round(Math.abs(event.scroll?.delta ?? 1)), Math.max(2, Math.floor(rightH / 2))))
            const rdv = rightDiffViewRef.current
            const totalRows = pane === 2 && fileDiffMode === 'viewer' ? (diffLayout === 'split' ? (rdv?.splitRows.length ?? 0) : (rdv?.rows.length ?? 0)) : 0
            if (totalRows > 0 && !wrapDiffLines) setDiffCursorRow((current) => clampNumber(current + direction * amount, 0, totalRows - 1))
            diffScrollRef.current?.scrollBy(direction * amount)
            if (totalRows > 0 && wrapDiffLines) setDiffCursorRow(Math.min(totalRows - 1, diffRowAt(geometry, diffScrollRef.current?.scrollTop ?? 0)))
          }}
        >
          {window.before > 0 ? <box height={window.before} flexShrink={0} /> : null}
          {contentLoading && diffLines.length === 1 && diffLines[0] === 'Loading…' ? (
            <box width={rightW}>
              <text fg={theme.dim} wrapMode="none">
                loading…
              </text>
            </box>
          ) : pane === 2 && fileDiffMode === 'viewer' && rightDiffView && diffLayout === 'stack' ? (
            <>
              {rightDiffRows.slice(window.start, window.end).map((row, localIndex) => {
                const idx = window.start + localIndex
                const filePath = row.filePath ?? selectedFilePath
                if (!showHunkHeaders && row.tone === 'hunk') return null
                const isCursor = focusSide === 'right' && idx === diffCursorRow
                if (row.contextGap)
                  return (
                    <box
                      key={row.key}
                      height={1}
                      flexShrink={0}
                      width={rightW}
                      backgroundColor={isCursor ? theme.surface3 : theme.surface2}
                      onMouseUp={(event) => {
                        if (event.button !== 0) return
                        event.stopPropagation()
                        setFocusSide('right')
                        setDiffCursorRow(idx)
                        setDiffSelectionAnchorRow(null)
                        changeContext(row.contextGap!, event.modifiers.shift)
                      }}
                    >
                      <text fg={theme.cyan} wrapMode="none">
                        {fitTerminalText(`${isCursor ? `${icons.g('▶')} ` : '  '}${row.text ?? ''}`, rightW - 1)}
                      </text>
                    </box>
                  )
                const anchor = stackRowAnchor(row, filePath)
                const point = diffSelectionPointForStackRow(row)
                const singleRowSelection = point
                  ? {
                      start: point.lineNumber,
                      side: point.side,
                      end: point.lineNumber,
                      endSide: point.side,
                    }
                  : null
                const isSelectedDiffRow = focusSide === 'right' && idx >= diffSelectionStartIndex && idx <= diffSelectionEndIndex
                const isMouseSelectedDiffRow =
                  mouseCellSelection &&
                  idx >= Math.min(mouseCellSelection.startRow, mouseCellSelection.endRow) &&
                  idx <= Math.max(mouseCellSelection.startRow, mouseCellSelection.endRow)
                const currentSelectionRange = isSelectedDiffRow ? (diffSelectionCurrentSelection ?? singleRowSelection) : singleRowSelection
                const hasDraft = diffDraftSpan?.endIndex === idx
                const noteCards = (diffNotesByEndIndex.get(idx) ?? []).filter(({ key }) => draftNote?.rowKey !== key)
                const isHovered = hoveredDiffRowKey === row.key && anchor !== null
                const rowBackground = isSelectedDiffRow || isMouseSelectedDiffRow ? theme.surface3 : diffRowBackground(row, theme)
                return (
                  <React.Fragment key={row.key}>
                    <DiffStackRow
                      row={row}
                      theme={theme}
                      width={rightW}
                      height={codeHeights[idx]!}
                      gutterDigits={rightDiffGutterWidth}
                      showLineNumbers={showLineNumbers}
                      textColumns={rightDiffTextWidth}
                      tabWidth={diffTabWidth}
                      wrap={wrapDiffLines}
                      offset={visibleHorizontalOffset}
                      spans={
                        row.newLine != null
                          ? diffHighlights.get(row.filePath ?? '')?.new.get(row.newLine)
                          : diffHighlights.get(row.filePath ?? '')?.old.get(row.oldLine!)
                      }
                      cursor={isCursor}
                      background={rowBackground}
                      searchQuery={reviewActions.query}
                      onMouseDown={(event) => beginDiffMouseSelection(event, idx)}
                      onMouseDrag={(event) => updateDiffMouseSelection(event, idx)}
                      onMouseOver={(event) => {
                        activateDiffHover(row.key)
                        updateDiffMouseSelection(event, idx)
                      }}
                      onMouseMove={(event) => {
                        activateDiffHover(row.key)
                        updateDiffMouseSelection(event, idx)
                      }}
                      onMouseUp={(event) => {
                        if (event.button !== 0) return
                        event.stopPropagation()
                        setDiffCursorRow(idx)
                      }}
                      // Badge column: [+] on hover, ● on noted, blank otherwise
                      trailing={
                        isHovered ? (
                          <box
                            width={DIFF_BADGE_WIDTH}
                            onMouseUp={(event) => {
                              event.stopPropagation()
                              setDiffCursorRow(idx)
                              if (currentSelectionRange) {
                                const key = diffSelectionKey(filePath, currentSelectionRange)
                                setDraftNote({
                                  filePath: filePath ?? 'git diff',
                                  rowKey: key,
                                  range: currentSelectionRange,
                                  lineLabel: diffSelectionLineLabel(currentSelectionRange),
                                  text: diffNotes.get(key)?.author === 'agent' ? '' : (diffNotes.get(key)?.text ?? ''),
                                })
                              }
                            }}
                          >
                            <text fg={theme.cyan} bg={theme.surface3} wrapMode="none">
                              [+]
                            </text>
                          </box>
                        ) : noteCards.length > 0 ? (
                          <text fg={theme.violet} wrapMode="none">
                            {' '}
                            ●{' '}
                          </text>
                        ) : null
                      }
                    />
                    {hasDraft && draftNote ? renderNoteDraft(draftNote, rightW, draftNote.filePath, theme) : null}
                    {noteCards.map(({ key, note, label }) => (
                      <React.Fragment key={key}>
                        {renderNoteCard(
                          note,
                          rightW,
                          note.filePath,
                          theme,
                          label,
                          onSendDiffNoteToComposer ? () => sendDiffNoteToComposer(note, label) : undefined,
                        )}
                      </React.Fragment>
                    ))}
                  </React.Fragment>
                )
              })}
            </>
          ) : pane === 2 && fileDiffMode === 'viewer' && rightDiffView && diffLayout === 'split' ? (
            <>
              {rightSplitRows.slice(window.start, window.end).map((row, localIndex) => {
                const idx = window.start + localIndex
                const filePath = row.filePath ?? selectedFilePath
                if (!showHunkHeaders && row.tone === 'hunk') return null
                const isCursor = focusSide === 'right' && idx === diffCursorRow
                if (row.contextGap)
                  return (
                    <box
                      key={row.key}
                      height={1}
                      flexShrink={0}
                      width={rightW}
                      backgroundColor={isCursor ? theme.surface3 : theme.surface2}
                      onMouseUp={(event) => {
                        if (event.button !== 0) return
                        event.stopPropagation()
                        setFocusSide('right')
                        setDiffCursorRow(idx)
                        setDiffSelectionAnchorRow(null)
                        changeContext(row.contextGap!, event.modifiers.shift)
                      }}
                    >
                      <text fg={theme.cyan} wrapMode="none">
                        {fitTerminalText(`${isCursor ? `${icons.g('▶')} ` : '  '}${row.text ?? ''}`, rightW - 1)}
                      </text>
                    </box>
                  )
                const anchor = splitRowAnchor(row, filePath)
                const point = diffSelectionPointForSplitRow(row)
                const singleRowSelection = point
                  ? {
                      start: point.lineNumber,
                      side: point.side,
                      end: point.lineNumber,
                      endSide: point.side,
                    }
                  : null
                const isSelectedDiffRow = focusSide === 'right' && idx >= diffSelectionStartIndex && idx <= diffSelectionEndIndex
                const isMouseSelectedDiffRow =
                  mouseCellSelection &&
                  idx >= Math.min(mouseCellSelection.startRow, mouseCellSelection.endRow) &&
                  idx <= Math.max(mouseCellSelection.startRow, mouseCellSelection.endRow)
                const currentSelectionRange = isSelectedDiffRow ? (diffSelectionCurrentSelection ?? singleRowSelection) : singleRowSelection
                const hasDraft = diffDraftSpan?.endIndex === idx
                const noteCards = (diffNotesByEndIndex.get(idx) ?? []).filter(({ key }) => draftNote?.rowKey !== key)
                // Full-width header rows (file label, hunk header, tree summary)
                if (row.tone !== 'split-change' && row.tone !== 'split-context') {
                  const fg = row.tone === 'file' || row.tone === 'hunk' ? theme.cyan : theme.dim
                  const bg =
                    isSelectedDiffRow || isMouseSelectedDiffRow
                      ? theme.surface3
                      : row.tone === 'hunk'
                        ? theme.diffMetaBg
                        : row.tone === 'file'
                          ? theme.surface2
                          : undefined
                  return (
                    <React.Fragment key={row.key}>
                      <box
                        width={rightW}
                        backgroundColor={bg}
                        onMouseDown={(event) => beginDiffMouseSelection(event, idx)}
                        onMouseDrag={(event) => updateDiffMouseSelection(event, idx)}
                        onMouseOver={(event) => updateDiffMouseSelection(event, idx)}
                        onMouseMove={(event) => updateDiffMouseSelection(event, idx)}
                        onMouseUp={(event) => {
                          if (event.button !== 0) return
                          event.stopPropagation()
                          setDiffCursorRow(idx)
                        }}
                      >
                        <text fg={isCursor ? theme.cyan : fg} wrapMode="none">
                          {fitTerminalText((isCursor ? `${icons.g('▶')} ` : '') + (row.text ?? ''), rightW - 1)}
                        </text>
                      </box>
                      {hasDraft && draftNote ? renderNoteDraft(draftNote, rightW, draftNote.filePath, theme) : null}
                      {noteCards.map(({ key, note, label }) => (
                        <React.Fragment key={key}>
                          {renderNoteCard(
                            note,
                            rightW,
                            note.filePath,
                            theme,
                            label,
                            onSendDiffNoteToComposer ? () => sendDiffNoteToComposer(note, label) : undefined,
                          )}
                        </React.Fragment>
                      ))}
                    </React.Fragment>
                  )
                }
                // Paired change/context rows — hover shows [+] badge on divider
                const isHoveredSplit = hoveredDiffRowKey === row.key && anchor !== null
                const divider = { text: noteCards.length > 0 ? '●' : '│', fg: noteCards.length > 0 ? theme.violet : isCursor ? theme.cyan : theme.border }
                const dividerInside = !isHoveredSplit && Boolean(row.right) && row.right!.kind !== 'empty' && !splitSideBg(row.right!, theme)
                return (
                  <React.Fragment key={row.key}>
                    <box
                      width={rightW}
                      height={codeHeights[idx]}
                      flexShrink={0}
                      flexDirection="row"
                      backgroundColor={isSelectedDiffRow || isMouseSelectedDiffRow ? theme.surface3 : undefined}
                      onMouseDown={(event) => beginDiffMouseSelection(event, idx)}
                      onMouseDrag={(event) => updateDiffMouseSelection(event, idx)}
                      onMouseOver={(event) => {
                        activateDiffHover(row.key)
                        updateDiffMouseSelection(event, idx)
                      }}
                      onMouseMove={(event) => {
                        activateDiffHover(row.key)
                        updateDiffMouseSelection(event, idx)
                      }}
                      onMouseUp={(event) => {
                        if (event.button !== 0) return
                        event.stopPropagation()
                        setDiffCursorRow(idx)
                      }}
                    >
                      {renderSplitSide(
                        row.left ? { ...row.left, spans: diffHighlights.get(row.filePath ?? '')?.old.get(row.left.lineNum!) ?? row.left.spans } : undefined,
                        splitHalfW,
                        splitLeftTextW,
                        theme,
                        showLineNumbers,
                        splitGutterCols,
                        rightDiffGutterWidth,
                        diffTabWidth,
                        wrapDiffLines,
                        visibleHorizontalOffset,
                        codeHeights[idx]!,
                        reviewActions.query,
                      )}
                      {isHoveredSplit ? (
                        <box
                          width={1}
                          onMouseUp={(event) => {
                            event.stopPropagation()
                            setDiffCursorRow(idx)
                            if (currentSelectionRange) {
                              const key = diffSelectionKey(filePath, currentSelectionRange)
                              setDraftNote({
                                filePath: filePath ?? 'git diff',
                                rowKey: key,
                                range: currentSelectionRange,
                                lineLabel: diffSelectionLineLabel(currentSelectionRange),
                                text: diffNotes.get(key)?.author === 'agent' ? '' : (diffNotes.get(key)?.text ?? ''),
                              })
                            }
                          }}
                        >
                          <text fg={theme.cyan} bg={theme.surface3} wrapMode="none">
                            +
                          </text>
                        </box>
                      ) : dividerInside ? null : (
                        <text fg={divider.fg}>{divider.text}</text>
                      )}
                      {renderSplitSide(
                        row.right ? { ...row.right, spans: diffHighlights.get(row.filePath ?? '')?.new.get(row.right.lineNum!) ?? row.right.spans } : undefined,
                        splitRightHalfW,
                        splitRightTextW,
                        theme,
                        showLineNumbers,
                        splitGutterCols,
                        rightDiffGutterWidth,
                        diffTabWidth,
                        wrapDiffLines,
                        visibleHorizontalOffset,
                        codeHeights[idx]!,
                        reviewActions.query,
                        dividerInside ? divider : undefined,
                      )}
                    </box>
                    {hasDraft && draftNote ? renderNoteDraft(draftNote, rightW, draftNote.filePath, theme) : null}
                    {noteCards.map(({ key, note, label }) => (
                      <React.Fragment key={key}>
                        {renderNoteCard(
                          note,
                          rightW,
                          note.filePath,
                          theme,
                          label,
                          onSendDiffNoteToComposer ? () => sendDiffNoteToComposer(note, label) : undefined,
                        )}
                      </React.Fragment>
                    ))}
                  </React.Fragment>
                )
              })}
            </>
          ) : (
            <>
              {diffLines.slice(window.start, window.end).map((line, localIndex) => {
                const i = window.start + localIndex
                const fg =
                  pane === 1
                    ? // The Status pane is prose, not a patch: headings lead, trouble is red, paths recede.
                      /conflict|in progress|missing \(|unreadable|is gone/.test(line)
                      ? theme.red
                      : line.startsWith('    ')
                        ? theme.dim
                        : line.startsWith('  ')
                          ? theme.muted
                          : theme.text
                    : line.startsWith('+') && !line.startsWith('+++')
                      ? theme.green
                      : line.startsWith('-') && !line.startsWith('---')
                        ? theme.red
                        : line.startsWith('@@')
                          ? theme.cyan
                          : line.startsWith('diff ') || line.startsWith('index ') || line.startsWith('---') || line.startsWith('+++')
                            ? theme.muted
                            : theme.text
                return (
                  <box key={i} width={rightW} height={diffTextHeight(line, rightW - 1, diffTabWidth, wrapDiffLines)} flexShrink={0}>
                    <DiffCodeText
                      text={line || ' '}
                      columns={rightW - 1}
                      tabWidth={diffTabWidth}
                      wrap={wrapDiffLines}
                      offset={visibleHorizontalOffset}
                      fg={fg}
                    />
                  </box>
                )
              })}
            </>
          )}
          {window.after > 0 ? <box height={window.after} flexShrink={0} /> : null}
        </scrollbox>
      </box>

      {/* ── Diff source picker ──────────────────────────── */}
      {sourceMenuOpen
        ? (() => {
            // Only the rows around the cursor are mounted: a repo can hold 60
            // checkpoints and the popover is not tall enough for them.
            const menuH = Math.min(sourceMenuItems.length + 2, Math.max(6, popH - 6))
            const visibleRows = menuH - 2
            const firstRow = clampNumber(sourceMenuCursor - Math.floor(visibleRows / 2), 0, Math.max(0, sourceMenuItems.length - visibleRows))
            const menuW = Math.min(Math.max(Math.floor(popW / 2), 34), Math.max(popW - 6, 20))
            return (
              <box
                position="absolute"
                left={2}
                top={2}
                width={menuW}
                height={menuH}
                flexDirection="column"
                border
                borderStyle="rounded"
                borderColor={theme.cyan}
                backgroundColor={theme.surface2}
                zIndex={(zIndex ?? 50) + 1}
                title=" Diff source "
                titleColor={theme.cyan}
              >
                {turnsScopedNotice ? (
                  <box paddingX={1}>
                    <text fg={theme.dim} wrapMode="none">
                      {fitTerminalText(turnsScopedNotice, menuW - 4)}
                    </text>
                  </box>
                ) : null}
                {turns.length === 0 ? (
                  <box paddingX={1}>
                    <text fg={theme.dim} wrapMode="none">
                      {fitTerminalText(sessionId ? 'no turns recorded for this session' : 'no turn checkpoints yet', menuW - 4)}
                    </text>
                  </box>
                ) : null}
                {sourceMenuItems.slice(firstRow, firstRow + visibleRows).map((item, offset) => {
                  const index = firstRow + offset
                  const isCursor = index === sourceMenuCursor
                  const isActive = isSameSelection(item.selection, sourceSelection)
                  const detail = item.detail ? ` ${item.detail}` : ''
                  const head = `${isActive ? icons.g('●') : ' '} ${item.label}`
                  const room = Math.max(menuW - 4 - head.length - detail.length - 1, 0)
                  const secondary = item.secondary && room > 3 ? ` ${fitTerminalText(item.secondary, room)}` : ''
                  return (
                    <box
                      key={item.label}
                      paddingX={1}
                      backgroundColor={isCursor ? theme.cyan : undefined}
                      onMouseDown={(event: { button: number; stopPropagation?: () => void }) => {
                        if (event.button !== 0) return
                        event.stopPropagation?.()
                        setSourceSelection(item.selection)
                        closeSourceMenu()
                      }}
                    >
                      <text fg={isCursor ? theme.surface : isActive ? theme.cyan : theme.text} wrapMode="none">
                        {fitTerminalText(`${head}${secondary}${detail}`, menuW - 3)}
                      </text>
                    </box>
                  )
                })}
              </box>
            )
          })()
        : null}
    </box>
  )
}
