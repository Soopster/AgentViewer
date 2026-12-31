'use client'

import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import { EditProvider, FileDiff, MultiFileDiff } from '@pierre/diffs/react'
import { Editor, type EditorFactory } from '@pierre/diffs/edit'
import {
  UnresolvedFile as UnresolvedFileClass,
  type DiffLineAnnotation,
  type FileDiffContentsLoader,
  type FileDiffMetadata,
  type FileDiffOptions,
  type SelectedLineRange,
} from '@pierre/diffs'
import { patchFiles } from '@/lib/patchFiles'
import { createFileTreeIconResolver, getBuiltInSpriteSheet, prepareFileTreeInput } from '@pierre/trees'
import { DIFF_CODE_THEME } from '@/lib/diffCodeTheme'
import { useCodeTheme } from './CodeThemeContext'
import { DiffWorkerPool } from '@/components/DiffWorkerPool'
import { EDITABLE_DIFF_HIGHLIGHTER_OPTIONS } from '@/components/pierreDiffWorker'

// Editable surfaces need token-level (not line-level) highlight patching so the
// worker can re-highlight around the cursor without discarding editor state.
const DIFF_WORKER_HIGHLIGHTER_OPTIONS = EDITABLE_DIFF_HIGHLIGHTER_OPTIONS

export type PierreDiffStyle = 'stacked' | 'split'
export type PierreChangeStyle = 'classic' | 'bars' | 'none'
export type PierreInlineDiffStyle = 'word-alt' | 'word' | 'char' | 'none'
export type PierreAnnotationMetadata = {
  filePath?: string
  noteId: string
  text: string
  rangeLabel: string
  kind: 'thread' | 'draft'
}
export type PierreDiffAnnotation<T = PierreAnnotationMetadata> = DiffLineAnnotation<T>

export type PierreDiffPresentation = {
  diffStyle?: PierreDiffStyle
  changeStyle?: PierreChangeStyle
  inlineDiffStyle?: PierreInlineDiffStyle
  wrap?: boolean
  showLineNumbers?: boolean
  showHunkHeaders?: boolean
  showBackgrounds?: boolean
}

const COMPLETE_TREE_ICONS = { set: 'complete', colored: true } as const
const COMPLETE_TREE_SPRITE = getBuiltInSpriteSheet('complete')
const COMPLETE_TREE_ICON_RESOLVER = createFileTreeIconResolver(COMPLETE_TREE_ICONS)
const FileDiffAny = FileDiff as any
const MultiFileDiffAny = MultiFileDiff as any

export const DIFF_CODE_OPTIONS = { theme: DIFF_CODE_THEME }
export const DIFF_CODE_CSS = `
    :host {
      --diffs-font-family: 'IBM Plex Mono', monospace;
      --diffs-header-font-family: 'IBM Plex Sans', system-ui, sans-serif;
      --diffs-font-size: 12px;
      --diffs-line-height: 19px;
      --diffs-addition-color-override: var(--code-add);
      --diffs-deletion-color-override: var(--code-delete);
      --diffs-modified-color-override: var(--code-modified);
      --diffs-bg-addition-override: color-mix(in srgb, var(--code-add) 13%, var(--diffs-background));
      --diffs-bg-deletion-override: color-mix(in srgb, var(--code-delete) 14%, var(--diffs-background));
      --diffs-fg-number-override: color-mix(in srgb, var(--diffs-foreground) 74%, var(--diffs-background));
    }
`

const DIFF_OPTIONS: FileDiffOptions<undefined, undefined> = {
  ...DIFF_CODE_OPTIONS,
  diffStyle: 'unified',
  diffIndicators: 'classic',
  overflow: 'wrap',
  hunkSeparators: 'line-info-basic',
  lineDiffType: 'word',
  enableLineSelection: true,
  disableVirtualizationBuffers: true,
  unsafeCSS: `
    ${DIFF_CODE_CSS}
    [data-diffs-header=default] {
      min-height: 30px;
      padding-inline: 10px;
      border-block-end: 1px solid var(--border);
      background: var(--surface-2);
    }
    [data-file-info] {
      color: var(--text-2);
      background: var(--surface-2);
      border-color: var(--border);
    }
  `,
}

function getDiffOptions(presentation?: PierreDiffPresentation): FileDiffOptions<undefined, undefined> {
  if (!presentation) return DIFF_OPTIONS

  const diffIndicators = presentation.changeStyle === 'bars' ? 'bars' : presentation.changeStyle === 'none' ? 'none' : 'classic'

  return {
    ...DIFF_OPTIONS,
    diffStyle: presentation.diffStyle === 'split' ? 'split' : 'unified',
    diffIndicators,
    disableBackground: presentation.showBackgrounds === false,
    lineDiffType: presentation.inlineDiffStyle ?? DIFF_OPTIONS.lineDiffType,
    overflow: presentation.wrap === false ? 'scroll' : 'wrap',
    disableLineNumbers: presentation.showLineNumbers === false,
    hunkSeparators: presentation.showHunkHeaders === false ? 'simple' : DIFF_OPTIONS.hunkSeparators,
  }
}

type PierreDiffFrameProps = {
  children: React.ReactNode
  maxHeight?: number | null
  editable?: boolean
}

function PierreDiffFrame({ children, maxHeight, editable }: PierreDiffFrameProps) {
  const { variables } = useCodeTheme()
  return (
    <DiffWorkerPool highlighterOptions={editable ? DIFF_WORKER_HIGHLIGHTER_OPTIONS : undefined}>
      <div
        style={{
          maxHeight: maxHeight ?? undefined,
          overflow: maxHeight != null ? 'auto' : undefined,
          borderTop: '1px solid var(--border)',
          ...variables,
          background: 'var(--diffs-background)',
          color: 'var(--diffs-foreground)',
        }}
      >
        <PierreBuiltInIconSprite />
        {children}
      </div>
    </DiffWorkerPool>
  )
}

export function PierreFileDiffView({
  oldStr,
  newStr,
  filePath,
  maxHeight = 500,
  presentation,
  selectedLines,
  onSelectedLinesChange,
  lineAnnotations,
  renderAnnotation,
  onGutterUtilityClick,
}: {
  oldStr: string
  newStr: string
  filePath?: string
  maxHeight?: number | null
  presentation?: PierreDiffPresentation
  selectedLines?: SelectedLineRange | null
  onSelectedLinesChange?: (selection: SelectedLineRange | null) => void
  lineAnnotations?: PierreDiffAnnotation[]
  renderAnnotation?: (annotation: PierreDiffAnnotation) => ReactNode
  onGutterUtilityClick?: (range: SelectedLineRange) => void
}) {
  const oldFile = useMemo(
    () => ({
      name: filePath || 'previous',
      contents: oldStr,
    }),
    [filePath, oldStr],
  )
  const newFile = useMemo(
    () => ({
      name: filePath || 'current',
      contents: newStr,
    }),
    [filePath, newStr],
  )

  return (
    <PierreDiffFrame maxHeight={maxHeight}>
      <MultiFileDiffAny
        oldFile={oldFile}
        newFile={newFile}
        options={{
          ...getDiffOptions(presentation),
          ...(onGutterUtilityClick ? { enableGutterUtility: true, onGutterUtilityClick } : {}),
          onLineSelectionStart: onSelectedLinesChange,
          onLineSelectionChange: onSelectedLinesChange,
          onLineSelectionEnd: onSelectedLinesChange,
          onLineSelected: onSelectedLinesChange,
        }}
        lineAnnotations={lineAnnotations}
        selectedLines={selectedLines}
        renderAnnotation={renderAnnotation}
      />
    </PierreDiffFrame>
  )
}

/**
 * A file with git conflict markers, drawn as current/incoming sections with a
 * per-conflict choice (current, incoming, both). `contents` is read once: the
 * view owns the file from there, and every choice reports the resolved text
 * through `onContentsChange`. Remount it (change `key`) to load another file.
 *
 * This drives the vanilla `UnresolvedFile`, not the React component: the React
 * wrapper keeps the resolved file private, and the caller needs it to save.
 */
export function PierreUnresolvedFileView({
  filePath,
  contents,
  maxHeight = 480,
  onContentsChange,
}: {
  filePath: string
  contents: string
  maxHeight?: number | null
  onContentsChange: (contents: string) => void
}) {
  const { variables } = useCodeTheme()
  const hostRef = useRef<HTMLDivElement>(null)
  const changeRef = useRef(onContentsChange)
  useEffect(() => {
    changeRef.current = onContentsChange
  }, [onContentsChange])
  const initial = useRef({ filePath, contents })
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const instance = new UnresolvedFileClass({
      ...DIFF_OPTIONS,
      mergeConflictActionsType: 'default',
      onMergeConflictResolve: (file: { contents: string }) => changeRef.current(file.contents),
    } as never)
    instance.render({ file: { name: initial.current.filePath, contents: initial.current.contents }, containerWrapper: host })
    return () => instance.cleanUp()
  }, [])
  return (
    <div
      style={{
        maxHeight: maxHeight ?? undefined,
        overflow: maxHeight != null ? 'auto' : undefined,
        borderTop: '1px solid var(--border)',
        ...variables,
        background: 'var(--diffs-background)',
        color: 'var(--diffs-foreground)',
      }}
    >
      <PierreBuiltInIconSprite />
      <div ref={hostRef} />
    </div>
  )
}

const MultiFileDiffEditable = MultiFileDiff as unknown as (props: Record<string, unknown>) => React.JSX.Element

/**
 * Working-tree diff whose right-hand side is a live editor. The old side stays
 * the committed text, so the diff re-renders against HEAD as the user types.
 */
export function PierreEditableFileDiffView({
  headStr,
  workingStr,
  filePath,
  maxHeight = null,
  presentation,
  editStateKey,
  onEditedContentChange,
}: {
  headStr: string
  workingStr: string
  filePath: string
  maxHeight?: number | null
  presentation?: PierreDiffPresentation
  /** Retains the draft and undo history under this key across unmounts. */
  editStateKey?: string
  onEditedContentChange: (contents: string) => void
}) {
  const oldFile = useMemo(() => ({ name: filePath, contents: headStr }), [filePath, headStr])
  const newFile = useMemo(() => ({ name: filePath, contents: workingStr }), [filePath, workingStr])

  const changeRef = useRef(onEditedContentChange)
  useEffect(() => {
    changeRef.current = onEditedContentChange
  }, [onEditedContentChange])

  // The factory must forward the editor type, the options and the retention
  // key the component hands it — those are how the surface's own callbacks and
  // its draft retention reach the editor instance. @pierre/diffs 1.4 made the
  // surface an explicit constructor argument.
  const createEditor: EditorFactory<undefined, undefined> = useCallback(
    (editorType, options, key) => new Editor(editorType, { ...options, historyMaxEntries: 500 }, key),
    [],
  )

  const options = useMemo(
    () => ({
      ...getDiffOptions(presentation),
      enableLineSelection: false,
    }),
    [presentation],
  )

  return (
    <PierreDiffFrame maxHeight={maxHeight} editable>
      <EditProvider createEditor={createEditor}>
        <MultiFileDiffEditable
          oldFile={oldFile}
          newFile={newFile}
          options={options}
          edit
          // Retains this file's draft *and* its undo history for as long as the
          // page lives, so leaving the file and coming back resumes the edit
          // instead of discarding it. Keyed by path: two files must not share
          // one buffer.
          editStateKey={editStateKey}
          // 1.4 reports document changes as a first-class prop, so the factory
          // no longer has to wrap the surface's own onChange to see them.
          onEditChange={(event: { file: { contents: string } }) => changeRef.current(event.file.contents)}
        />
      </EditProvider>
    </PierreDiffFrame>
  )
}

export function PierrePatchDiffView({
  patch,
  maxHeight = 500,
  emptyLabel = 'No textual diff.',
  presentation,
  selectedLines,
  onSelectedLinesChange,
  lineAnnotations,
  renderAnnotation,
  onGutterUtilityClick,
  loadDiffFiles,
  reveal,
  onReveal,
}: {
  patch: string
  maxHeight?: number | null
  emptyLabel?: string
  presentation?: PierreDiffPresentation
  selectedLines?: SelectedLineRange | null
  onSelectedLinesChange?: (selection: SelectedLineRange | null) => void
  lineAnnotations?: PierreDiffAnnotation[]
  renderAnnotation?: (annotation: PierreDiffAnnotation) => ReactNode
  onGutterUtilityClick?: (range: SelectedLineRange) => void
  /**
   * Supplies whole-file contents for a patch-parsed diff. Patches only carry
   * their own hunks, so without this the renderer cannot expand context
   * between them. Omit to keep a diff strictly read-only.
   */
  loadDiffFiles?: FileDiffContentsLoader
  reveal?: { token: string; filePath: string; range?: SelectedLineRange }
  onReveal?: (token: string) => void
}) {
  const files = useMemo(() => parsePatchDiffFiles(patch), [patch])
  const annotations = useMemo(() => {
    if (!reveal?.range) return lineAnnotations
    return [
      ...(lineAnnotations ?? []),
      {
        side: reveal.range.side ?? 'additions',
        lineNumber: reveal.range.start,
        metadata: { filePath: reveal.filePath, noteId: `reveal:${reveal.token}`, text: '', rangeLabel: '', kind: 'thread' as const },
      },
    ]
  }, [lineAnnotations, reveal])

  if (files.length === 0) {
    return (
      <PierreDiffFrame maxHeight={maxHeight}>
        <PierreFallbackDiffView text={patch || emptyLabel} presentation={presentation} />
      </PierreDiffFrame>
    )
  }

  return (
    <PierreDiffFrame maxHeight={maxHeight}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 8 }}>
        {files.map((file, index) => (
          <FileDiffAny
            key={`${file.prevName ?? ''}:${file.name}:${index}`}
            fileDiff={file}
            lineAnnotations={annotations?.filter((annotation) => {
              if (!annotation.metadata?.filePath) return true
              return annotation.metadata.filePath === displayPath(file)
            })}
            options={{
              ...getDiffOptions(presentation),
              ...(onGutterUtilityClick ? { enableGutterUtility: true, onGutterUtilityClick } : {}),
              ...(loadDiffFiles ? { loadDiffFiles } : {}),
              onLineSelectionStart: onSelectedLinesChange,
              onLineSelectionChange: onSelectedLinesChange,
              onLineSelectionEnd: onSelectedLinesChange,
              onLineSelected: onSelectedLinesChange,
            }}
            selectedLines={selectedLines}
            renderAnnotation={(annotation: PierreDiffAnnotation) =>
              annotation.metadata?.noteId === `reveal:${reveal?.token}` && reveal ? (
                <ReviewRevealMarker token={reveal.token} onReveal={onReveal} />
              ) : (
                renderAnnotation?.(annotation)
              )
            }
          />
        ))}
      </div>
    </PierreDiffFrame>
  )
}

/** A mounted line annotation is proof the requested source line exists in the rendered diff. */
function ReviewRevealMarker({ token, onReveal }: { token: string; onReveal?: (token: string) => void }) {
  const element = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!element.current) return
    element.current.scrollIntoView({ block: 'center' })
    onReveal?.(token)
  }, [onReveal, token])
  return <div ref={element} aria-label="Requested review location" />
}

function parsePatchDiffFiles(patch: string): FileDiffMetadata[] {
  if (!patch.trim()) return []
  try {
    const files = patchFiles(patch)
    if (files.length <= 1) return files

    const prepared = prepareFileTreeInput(
      files.map((file) => displayPath(file)),
      {
        flattenEmptyDirectories: true,
        sort: 'default',
      },
    )
    const order = new Map(prepared.paths.map((path, index) => [path, index]))
    return [...files].sort((left, right) => {
      const leftPath = displayPath(left)
      const rightPath = displayPath(right)
      return (order.get(leftPath) ?? Number.MAX_SAFE_INTEGER) - (order.get(rightPath) ?? Number.MAX_SAFE_INTEGER) || leftPath.localeCompare(rightPath)
    })
  } catch {
    return []
  }
}

function displayPath(file: FileDiffMetadata): string {
  return (file.name || file.prevName || 'unknown').replace(/^[ab]\//, '')
}

export function PierreFileTypeIcon({ filePath }: { filePath: string }) {
  const icon = useMemo(() => COMPLETE_TREE_ICON_RESOLVER.resolveIcon('file-tree-icon-file', filePath), [filePath])
  return (
    <svg aria-hidden="true" focusable="false" width={14} height={14} viewBox="0 0 16 16" style={{ flexShrink: 0, color: 'var(--text-3)' }}>
      <use href={`#${icon.name}`} />
    </svg>
  )
}

export function PierreBuiltInIconSprite() {
  const spriteRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const node = spriteRef.current
    if (!node || node.childNodes.length > 0) return
    node.innerHTML = COMPLETE_TREE_SPRITE
  }, [])

  return <span ref={spriteRef} aria-hidden="true" style={{ display: 'none' }} />
}

function PierreFallbackDiffView({ text, presentation }: { text: string; presentation?: PierreDiffPresentation }) {
  const lines = text.split('\n').slice(0, 240)
  if (presentation?.diffStyle === 'split') {
    const rows = buildSplitFallbackRows(lines)
    return (
      <div style={{ padding: '8px 10px', fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, lineHeight: '17px' }}>
        {rows.map((row, index) => {
          if (row.kind === 'header') {
            return (
              <div
                key={`${index}:${row.kind}:${row.text}`}
                style={{ color: 'var(--code-modified)', background: 'var(--diffs-background)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
              >
                {row.text}
              </div>
            )
          }
          if (row.kind === 'meta') {
            return (
              <div key={`${index}:${row.kind}:${row.text}`} style={{ color: 'var(--diffs-foreground)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {row.text}
              </div>
            )
          }
          return (
            <div key={`${index}:${row.kind}:${row.leftText}:${row.rightText}`} style={{ display: 'flex', width: '100%' }}>
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  background:
                    row.leftKind === 'deletion'
                      ? 'color-mix(in srgb, var(--code-delete) 14%, var(--diffs-background))'
                      : row.leftKind === 'empty'
                        ? 'var(--diffs-background)'
                        : undefined,
                  color: row.leftKind === 'deletion' ? 'var(--code-delete)' : 'var(--diffs-foreground)',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  paddingRight: 8,
                }}
              >
                {row.leftText || ' '}
              </div>
              <div style={{ width: 1, background: 'var(--border)' }} />
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  background:
                    row.rightKind === 'addition'
                      ? 'color-mix(in srgb, var(--code-add) 13%, var(--diffs-background))'
                      : row.rightKind === 'empty'
                        ? 'var(--diffs-background)'
                        : undefined,
                  color: row.rightKind === 'addition' ? 'var(--code-add)' : 'var(--diffs-foreground)',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  paddingLeft: 8,
                }}
              >
                {row.rightText || ' '}
              </div>
            </div>
          )
        })}
      </div>
    )
  }
  return (
    <pre style={{ margin: 0, padding: '8px 10px', fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, lineHeight: '17px' }}>
      {lines.map((line, index) => {
        const isAdd = line.startsWith('+') && !line.startsWith('+++')
        const isDel = line.startsWith('-') && !line.startsWith('---')
        return (
          <div
            key={`${index}:${line}`}
            style={{
              color: isAdd ? 'var(--code-add)' : isDel ? 'var(--code-delete)' : 'var(--diffs-foreground)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {line || ' '}
          </div>
        )
      })}
    </pre>
  )
}

type SplitFallbackRow =
  | { kind: 'header'; text: string }
  | { kind: 'meta'; text: string }
  | { kind: 'pair'; leftKind: 'deletion' | 'context' | 'empty'; rightKind: 'addition' | 'context' | 'empty'; leftText: string; rightText: string }

function buildSplitFallbackRows(lines: string[]): SplitFallbackRow[] {
  const rows: SplitFallbackRow[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index] ?? ''
    if (!line) {
      index += 1
      continue
    }

    if (line.startsWith('@@') || line.startsWith('diff --git') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ')) {
      rows.push({ kind: 'header', text: line })
      index += 1
      continue
    }

    if (line.startsWith('-') && !line.startsWith('---')) {
      const deletions: string[] = []
      while (index < lines.length) {
        const next = lines[index] ?? ''
        if (!next.startsWith('-') || next.startsWith('---')) break
        deletions.push(next.slice(1))
        index += 1
      }

      const additions: string[] = []
      while (index < lines.length) {
        const next = lines[index] ?? ''
        if (!next.startsWith('+') || next.startsWith('+++')) break
        additions.push(next.slice(1))
        index += 1
      }

      const pairCount = Math.max(deletions.length, additions.length)
      for (let pairIndex = 0; pairIndex < pairCount; pairIndex += 1) {
        rows.push({
          kind: 'pair',
          leftKind: pairIndex < deletions.length ? 'deletion' : 'empty',
          rightKind: pairIndex < additions.length ? 'addition' : 'empty',
          leftText: deletions[pairIndex] ?? '',
          rightText: additions[pairIndex] ?? '',
        })
      }
      continue
    }

    if (line.startsWith('+') && !line.startsWith('+++')) {
      rows.push({
        kind: 'pair',
        leftKind: 'empty',
        rightKind: 'addition',
        leftText: '',
        rightText: line.slice(1),
      })
      index += 1
      continue
    }

    if (line.startsWith(' ')) {
      rows.push({
        kind: 'pair',
        leftKind: 'context',
        rightKind: 'context',
        leftText: line.slice(1),
        rightText: line.slice(1),
      })
      index += 1
      continue
    }

    rows.push({ kind: 'meta', text: line })
    index += 1
  }

  return rows
}
