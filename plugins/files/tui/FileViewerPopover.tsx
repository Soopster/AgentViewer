/** @jsxImportSource @opentui/react */
import { actionPointer, useCell, drawn, WindowedRows } from '../../../tui/opentui/shell/sdk'
import { SpanText } from '../../../tui/opentui/shell/sdk'
import { PopoverDetachButton } from '../../../tui/opentui/shell/sdk'
import { useWorkspaceState } from '../../../tui/opentui/shell/sdk'
import { displayHighlightClient } from '../../../tui/opentui/shell/sdkHighlight'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ScrollBoxRenderable, SyntaxStyle } from '@opentui/core'
import { open, readdir, stat } from 'node:fs/promises'
import { dirname, extname, join, resolve } from 'node:path'
import type { TuiThemePalette } from '../../../tui/opentui/shell/sdk'
import { detectCodeFiletypeFromPath } from '../../../tui/opentui/shell/sdk'

export type FileViewerKeyEvent = {
  name: string
  ctrl: boolean
  shift: boolean
  sequence: string
}

type Props = {
  cwd?: string | null
  /** Docked in the surface panel: fill the given box in flow, no scrim margin. */
  docked?: boolean
  /** Shows the `⧉ window` button: break the popover out into a window. */
  onDetach?: () => void
  theme: TuiThemePalette
  width: number
  height: number
  syntaxStyle: SyntaxStyle
  velocityScrollEnabled: boolean
  onClose: () => void
  onKeyHandlerReady: (handler: (key: FileViewerKeyEvent) => void) => void
  onInsertPath?: (path: string) => void
  onEditPath?: (path: string) => void
  // When provided the popover acts as a folder picker: Enter (or `o`) chooses a
  // directory and closes instead of previewing files. Files stay browsable but
  // are not selectable.
  onSelectDirectory?: (path: string) => void
  onToggleVelocityScroll: () => void
}

type FileEntry = {
  name: string
  path: string
  kind: 'directory' | 'file' | 'symlink' | 'other'
  size: number
  modified: number
}

type SortMode = 'name' | 'modified' | 'size'
type Preview =
  | { kind: 'empty'; message: string }
  | { kind: 'directory'; entries: FileEntry[] }
  | { kind: 'text'; lines: string[]; truncated: boolean }
  | { kind: 'binary'; size: number; extension: string }
  | { kind: 'error'; message: string }

const MAX_DIRECTORY_ENTRIES = 2_000
const MAX_PREVIEW_BYTES = 512 * 1024
const MAX_PREVIEW_LINES = 4_000
const PREVIEW_WINDOW_LINES = 400
const PREVIEW_WINDOW_SLIDE = Math.floor(PREVIEW_WINDOW_LINES / 2)
const PREVIEW_EDGE_ROWS = 8
const PREVIEW_SCROLL_POLL_MS = 120
const VELOCITY_SCROLL_RESET_MS = 160
const VELOCITY_SCROLL_RAMP_MS = 700
const VELOCITY_SCROLL_MAX_STEP = 8
const TEXT_EXTENSIONS = new Set([
  '.c',
  '.cc',
  '.cpp',
  '.css',
  '.csv',
  '.env',
  '.go',
  '.h',
  '.hpp',
  '.html',
  '.ini',
  '.java',
  '.js',
  '.json',
  '.jsx',
  '.log',
  '.lua',
  '.md',
  '.mjs',
  '.py',
  '.rb',
  '.rs',
  '.scss',
  '.sh',
  '.sql',
  '.svg',
  '.toml',
  '.ts',
  '.tsx',
  '.txt',
  '.vue',
  '.xml',
  '.yaml',
  '.yml',
  '.zsh',
])

type IconTone = 'folder' | 'code' | 'config' | 'document' | 'media' | 'archive' | 'git' | 'lock' | 'default'
type FileIcon = { glyph: string; tone: IconTone }

// Nerd Font icons are all BMP private-use glyphs, keeping them safe for the
// OpenTUI/Windows renderer while matching the icon-rich Yazi presentation.
const FOLDER_ICON: FileIcon = { glyph: '\uf07b', tone: 'folder' }
const SYMLINK_ICON: FileIcon = { glyph: '\uf0c1', tone: 'folder' }
const DEFAULT_FILE_ICON: FileIcon = { glyph: '\uf15b', tone: 'default' }
const FILE_ICONS_BY_NAME: Readonly<Record<string, FileIcon>> = {
  '.dockerignore': { glyph: '\uf308', tone: 'config' },
  '.editorconfig': { glyph: '\ue615', tone: 'config' },
  '.env': { glyph: '\uf462', tone: 'config' },
  '.gitignore': { glyph: '\ue702', tone: 'git' },
  'bun.lock': { glyph: '\uf023', tone: 'lock' },
  'cargo.lock': { glyph: '\ue7a8', tone: 'lock' },
  'cargo.toml': { glyph: '\ue7a8', tone: 'config' },
  dockerfile: { glyph: '\uf308', tone: 'config' },
  'go.mod': { glyph: '\ue626', tone: 'config' },
  'go.sum': { glyph: '\ue626', tone: 'lock' },
  license: { glyph: '\uf084', tone: 'document' },
  makefile: { glyph: '\ue673', tone: 'config' },
  'package-lock.json': { glyph: '\ue71e', tone: 'lock' },
  'package.json': { glyph: '\ue71e', tone: 'config' },
  'pnpm-lock.yaml': { glyph: '\uf023', tone: 'lock' },
  readme: { glyph: '\uf48a', tone: 'document' },
  'readme.md': { glyph: '\uf48a', tone: 'document' },
  'tsconfig.json': { glyph: '\ue628', tone: 'config' },
}
const FILE_ICONS_BY_EXTENSION: Readonly<Record<string, FileIcon>> = {
  c: { glyph: '\ue61e', tone: 'code' },
  cc: { glyph: '\ue61d', tone: 'code' },
  cpp: { glyph: '\ue61d', tone: 'code' },
  css: { glyph: '\ue749', tone: 'code' },
  csv: { glyph: '\uf1c3', tone: 'document' },
  gif: { glyph: '\uf1c5', tone: 'media' },
  go: { glyph: '\ue626', tone: 'code' },
  h: { glyph: '\ue61e', tone: 'code' },
  html: { glyph: '\ue736', tone: 'code' },
  jpeg: { glyph: '\uf1c5', tone: 'media' },
  jpg: { glyph: '\uf1c5', tone: 'media' },
  js: { glyph: '\ue74e', tone: 'code' },
  json: { glyph: '\ue60b', tone: 'config' },
  jsx: { glyph: '\ue7ba', tone: 'code' },
  lock: { glyph: '\uf023', tone: 'lock' },
  lua: { glyph: '\ue620', tone: 'code' },
  md: { glyph: '\uf48a', tone: 'document' },
  mjs: { glyph: '\ue74e', tone: 'code' },
  mp3: { glyph: '\uf1c7', tone: 'media' },
  mp4: { glyph: '\uf1c8', tone: 'media' },
  pdf: { glyph: '\uf1c1', tone: 'document' },
  png: { glyph: '\uf1c5', tone: 'media' },
  py: { glyph: '\ue73c', tone: 'code' },
  rb: { glyph: '\ue739', tone: 'code' },
  rs: { glyph: '\ue7a8', tone: 'code' },
  sh: { glyph: '\uf489', tone: 'code' },
  sql: { glyph: '\uf1c0', tone: 'code' },
  svg: { glyph: '\uf1c5', tone: 'media' },
  tar: { glyph: '\uf1c6', tone: 'archive' },
  toml: { glyph: '\ue615', tone: 'config' },
  ts: { glyph: '\ue628', tone: 'code' },
  tsx: { glyph: '\ue7ba', tone: 'code' },
  txt: { glyph: '\uf15c', tone: 'document' },
  vue: { glyph: '\ue6a0', tone: 'code' },
  yaml: { glyph: '\ue615', tone: 'config' },
  yml: { glyph: '\ue615', tone: 'config' },
  zip: { glyph: '\uf1c6', tone: 'archive' },
  zsh: { glyph: '\uf489', tone: 'code' },
}

function formatSize(bytes: number): string {
  if (bytes < 1_024) return `${bytes} B`
  if (bytes < 1_048_576) return `${(bytes / 1_024).toFixed(bytes < 10_240 ? 1 : 0)} KB`
  if (bytes < 1_073_741_824) return `${(bytes / 1_048_576).toFixed(1)} MB`
  return `${(bytes / 1_073_741_824).toFixed(1)} GB`
}

function fitText(value: string, width: number): string {
  if (width <= 0) return ''
  if (value.length <= width) return value
  if (width === 1) return '…'
  return `${value.slice(0, width - 1)}…`
}

function entryIcon(entry: FileEntry): FileIcon {
  if (entry.kind === 'directory') return FOLDER_ICON
  if (entry.kind === 'symlink') return SYMLINK_ICON
  const lowerName = entry.name.toLowerCase()
  const named = FILE_ICONS_BY_NAME[lowerName]
  if (named) return named
  const extension = extname(lowerName).slice(1)
  return FILE_ICONS_BY_EXTENSION[extension] ?? DEFAULT_FILE_ICON
}

function iconColor(icon: FileIcon, theme: TuiThemePalette): string {
  switch (icon.tone) {
    case 'folder':
      return theme.cyan
    case 'code':
      return theme.violet
    case 'config':
      return theme.amber
    case 'document':
      return theme.muted
    case 'media':
      return theme.pink
    case 'archive':
      return theme.red
    case 'git':
      return theme.green
    case 'lock':
      return theme.amber
    default:
      return theme.dim
  }
}

async function readDirectory(path: string, showHidden: boolean, sortMode: SortMode): Promise<FileEntry[]> {
  const dirents = await readdir(path, { withFileTypes: true })
  const visible = showHidden ? dirents : dirents.filter((entry) => !entry.name.startsWith('.'))
  const entries = await Promise.all(
    visible.slice(0, MAX_DIRECTORY_ENTRIES).map(async (entry): Promise<FileEntry> => {
      const entryPath = join(path, entry.name)
      const info = await stat(entryPath).catch(() => null)
      return {
        name: entry.name,
        path: entryPath,
        kind: entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : entry.isSymbolicLink() ? 'symlink' : 'other',
        size: info?.size ?? 0,
        modified: info?.mtimeMs ?? 0,
      }
    }),
  )
  return entries.sort((a, b) => {
    if (a.kind === 'directory' && b.kind !== 'directory') return -1
    if (a.kind !== 'directory' && b.kind === 'directory') return 1
    if (sortMode === 'modified' && a.modified !== b.modified) return b.modified - a.modified
    if (sortMode === 'size' && a.size !== b.size) return b.size - a.size
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  })
}

async function loadPreview(entry: FileEntry | null, showHidden: boolean, sortMode: SortMode): Promise<Preview> {
  if (!entry) return { kind: 'empty', message: 'Empty directory' }
  try {
    if (entry.kind === 'directory') {
      return { kind: 'directory', entries: await readDirectory(entry.path, showHidden, sortMode) }
    }
    if (entry.kind !== 'file') return { kind: 'binary', size: entry.size, extension: 'special file' }
    const handle = await open(entry.path, 'r')
    const sample = Buffer.alloc(Math.min(entry.size, MAX_PREVIEW_BYTES))
    const { bytesRead } = await handle.read(sample, 0, sample.length, 0).finally(() => handle.close())
    const content = sample.subarray(0, bytesRead)
    const extension = extname(entry.name).toLowerCase()
    const looksBinary = !TEXT_EXTENSIONS.has(extension) && content.subarray(0, 8_192).includes(0)
    if (looksBinary) return { kind: 'binary', size: entry.size, extension: extension.slice(1) || 'binary' }
    const allLines = content.toString('utf8').replace(/\r\n/g, '\n').split('\n')
    return {
      kind: 'text',
      lines: allLines.slice(0, MAX_PREVIEW_LINES),
      truncated: entry.size > MAX_PREVIEW_BYTES || allLines.length > MAX_PREVIEW_LINES,
    }
  } catch (error) {
    return { kind: 'error', message: error instanceof Error ? error.message : 'Unable to preview file' }
  }
}

export function FileViewerPopover({
  cwd,
  docked = false,
  onDetach,
  theme,
  width,
  height,
  syntaxStyle,
  velocityScrollEnabled,
  onClose,
  onKeyHandlerReady,
  onInsertPath,
  onEditPath,
  onSelectDirectory,
  onToggleVelocityScroll,
}: Props) {
  const directorySelect = typeof onSelectDirectory === 'function'
  const initialDirectory = resolve(cwd || process.cwd())
  const [directory, setDirectory] = useWorkspaceState('files:directory', initialDirectory)
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [parentEntries, setParentEntries] = useState<FileEntry[]>([])
  const [cursor, setCursor] = useWorkspaceState('files:cursor', 0)
  const [loading, setLoading] = useState(true)
  const [preview, setPreview] = useState<Preview>({ kind: 'empty', message: 'Loading…' })
  const [previewLoading, setPreviewLoading] = useState(false)
  const [showHidden, setShowHidden] = useWorkspaceState('files:showHidden', false)
  const [sortMode, setSortMode] = useWorkspaceState<SortMode>('files:sortMode', 'name')
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [filterMode, setFilterMode] = useState(false)
  const [filter, setFilter] = useWorkspaceState('files:filter', '')
  const hovered = useCell<FileEntry | null>(null)
  const [previewFocused, setPreviewFocused] = useState(false)
  const [previewExpanded, setPreviewExpanded] = useWorkspaceState('files:previewExpanded', false)
  const [previewWindowStart, setPreviewWindowStart] = useWorkspaceState('files:previewWindowStart', 0)
  const listScrollRef = useRef<ScrollBoxRenderable>(null)
  const parentScrollRef = useRef<ScrollBoxRenderable>(null)
  const previewScrollRef = useRef<ScrollBoxRenderable>(null)
  const requestRef = useRef(0)
  const pendingSelection = useRef<string | null>(null)
  const lastClick = useRef<{ path: string; time: number } | null>(null)
  const velocityScrollStateRef = useRef<{ direction: -1 | 1; streakStart: number; lastEventTime: number } | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void readDirectory(directory, showHidden, sortMode)
      .then((next) => {
        if (cancelled) return
        setEntries(next)
        const selectedPath = pendingSelection.current
        pendingSelection.current = null
        setCursor(
          Math.max(
            0,
            next.findIndex((entry) => entry.path === selectedPath),
          ),
        )
        listScrollRef.current?.scrollTo(0)
      })
      .catch((error) => {
        if (!cancelled) setPreview({ kind: 'error', message: error instanceof Error ? error.message : 'Unable to read directory' })
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [directory, refreshVersion, showHidden, sortMode])

  useEffect(() => {
    let cancelled = false
    void readDirectory(dirname(directory), showHidden, sortMode)
      .then((next) => {
        if (!cancelled) setParentEntries(next)
      })
      .catch(() => {
        if (!cancelled) setParentEntries([])
      })
    return () => {
      cancelled = true
    }
  }, [directory, refreshVersion, showHidden, sortMode])

  const filteredEntries = useMemo(() => {
    const query = filter.trim().toLowerCase()
    return query ? entries.filter((entry) => entry.name.toLowerCase().includes(query)) : entries
  }, [entries, filter])
  const selectedEntry = filteredEntries[Math.min(cursor, Math.max(0, filteredEntries.length - 1))] ?? null

  useEffect(() => {
    if (cursor >= filteredEntries.length) setCursor(Math.max(0, filteredEntries.length - 1))
  }, [cursor, filteredEntries.length])

  useEffect(() => {
    const request = ++requestRef.current
    setPreviewLoading(true)
    const timer = setTimeout(() => {
      void loadPreview(selectedEntry, showHidden, sortMode).then((next) => {
        if (requestRef.current !== request) return
        setPreview(next)
        setPreviewLoading(false)
        setPreviewWindowStart(0)
        previewScrollRef.current?.scrollTo(0)
      })
    }, 80)
    return () => {
      clearTimeout(timer)
      requestRef.current += 1
    }
  }, [selectedEntry, showHidden, sortMode])

  useEffect(() => {
    listScrollRef.current?.scrollTo(Math.max(0, cursor - 2))
  }, [cursor])

  // Preview window sliding: scrollbox emits no scroll events, so poll scrollTop
  // and recenter the mounted window around the viewport. Spacer boxes keep total
  // height stable so scrollTop maps to absolute line offsets.
  useEffect(() => {
    const totalLines = preview.kind === 'text' ? preview.lines.length : 0
    if (totalLines <= PREVIEW_WINDOW_LINES) return
    if (!previewFocused) return

    const interval = setInterval(() => {
      const sb = previewScrollRef.current
      if (!sb) return
      if (sb.scrollHeight <= sb.viewport.height) return
      const scrollTop = sb.scrollTop
      const viewportH = sb.viewport.height
      const start = previewWindowStart
      const end = start + PREVIEW_WINDOW_LINES

      if (scrollTop <= PREVIEW_EDGE_ROWS && start > 0) {
        const nextStart = Math.max(0, start - PREVIEW_WINDOW_SLIDE)
        setPreviewWindowStart(nextStart)
        return
      }
      const maxScroll = Math.max(0, sb.scrollHeight - sb.viewport.height)
      if (maxScroll - scrollTop <= PREVIEW_EDGE_ROWS && end < totalLines) {
        const nextStart = Math.min(totalLines - PREVIEW_WINDOW_LINES, start + PREVIEW_WINDOW_SLIDE)
        setPreviewWindowStart(nextStart)
      }
    }, PREVIEW_SCROLL_POLL_MS)
    return () => clearInterval(interval)
  }, [preview, previewFocused, previewWindowStart])

  const goParent = useCallback(() => {
    const parent = dirname(directory)
    if (parent === directory) return
    pendingSelection.current = directory
    setDirectory(parent)
    setFilter('')
    setPreviewFocused(false)
  }, [directory])

  const browseDirectory = useCallback((path: string, selectedPath?: string) => {
    pendingSelection.current = selectedPath ?? null
    setFilter('')
    setPreviewFocused(false)
    setDirectory(path)
  }, [])

  const activateMouseEntry = useCallback(
    (entry: FileEntry) => {
      if (entry.kind === 'directory') {
        browseDirectory(entry.path)
        return
      }
      if (directorySelect) return
      if (onEditPath) {
        onEditPath(entry.path)
        onClose()
      } else if (onInsertPath) {
        onInsertPath(entry.path)
        onClose()
      }
    },
    [browseDirectory, directorySelect, onEditPath, onInsertPath, onClose],
  )

  const clickEntry = useCallback(
    (entry: FileEntry, index: number) => {
      setCursor(index)
      setPreviewFocused(false)
      const now = performance.now()
      const double = lastClick.current?.path === entry.path && now - lastClick.current.time < 400
      lastClick.current = double ? null : { path: entry.path, time: now }
      if (double) activateMouseEntry(entry)
    },
    [activateMouseEntry],
  )

  // Descend into the highlighted directory (browse without selecting).
  const navigateInto = useCallback(() => {
    if (!selectedEntry || selectedEntry.kind !== 'directory') return
    setDirectory(selectedEntry.path)
    setFilter('')
    setPreviewFocused(false)
  }, [selectedEntry])

  const enterSelected = useCallback(() => {
    if (!selectedEntry) return
    if (directorySelect) {
      // Folder-picker mode: Enter chooses the highlighted directory.
      if (selectedEntry.kind === 'directory') {
        onSelectDirectory?.(selectedEntry.path)
        onClose()
      }
      return
    }
    if (selectedEntry.kind === 'directory') {
      navigateInto()
    } else if (onInsertPath) {
      onInsertPath(selectedEntry.path)
      onClose()
    }
  }, [directorySelect, navigateInto, onClose, onInsertPath, onSelectDirectory, selectedEntry])

  const velocityScrollStep = useCallback(
    (direction: -1 | 1): number => {
      if (!velocityScrollEnabled) return 1
      const now = performance.now()
      const state = velocityScrollStateRef.current
      if (!state || state.direction !== direction || now - state.lastEventTime > VELOCITY_SCROLL_RESET_MS) {
        velocityScrollStateRef.current = { direction, streakStart: now, lastEventTime: now }
        return 1
      }
      state.lastEventTime = now
      const progress = Math.max(0, Math.min(1, (now - state.streakStart) / VELOCITY_SCROLL_RAMP_MS))
      return Math.max(1, Math.round(1 + (VELOCITY_SCROLL_MAX_STEP - 1) * progress * progress))
    },
    [velocityScrollEnabled],
  )

  const handleKey = useCallback(
    (key: FileViewerKeyEvent) => {
      if (filterMode) {
        if (key.name === 'escape') {
          setFilterMode(false)
          setFilter('')
          return
        }
        if (key.name === 'return') {
          setFilterMode(false)
          return
        }
        if (key.name === 'backspace') {
          setFilter((value) => value.slice(0, -1))
          setCursor(0)
          return
        }
        if (!key.ctrl && key.sequence.length === 1 && key.sequence >= ' ') {
          setFilter((value) => value + key.sequence)
          setCursor(0)
        }
        return
      }
      if (key.name === 'escape') {
        if (previewExpanded) {
          setPreviewExpanded(false)
          return
        }
        onClose()
        return
      }
      if (key.sequence === 'q') {
        onClose()
        return
      }
      if (key.name === 'tab') {
        if (!previewExpanded) setPreviewFocused((value) => !value)
        return
      }
      if (key.sequence === '/') {
        setFilterMode(true)
        setFilter('')
        return
      }
      if (key.sequence === '.') {
        setShowHidden((value) => !value)
        return
      }
      if (key.sequence === 's') {
        setSortMode((value) => (value === 'name' ? 'modified' : value === 'modified' ? 'size' : 'name'))
        return
      }
      if ((key.name === 'v' && key.shift) || key.sequence === 'V') {
        velocityScrollStateRef.current = null
        onToggleVelocityScroll()
        return
      }
      if (key.sequence === 'e' && preview.kind !== 'directory' && preview.kind !== 'empty' && preview.kind !== 'error') {
        setPreviewExpanded((value) => !value)
        setPreviewFocused(true)
        return
      }
      if (key.sequence === 'E' && selectedEntry?.kind === 'file' && onEditPath) {
        onEditPath(selectedEntry.path)
        onClose()
        return
      }
      if (key.sequence === 'r') {
        setRefreshVersion((value) => value + 1)
        return
      }
      // Folder-picker mode: `o` chooses the directory currently being browsed.
      if (directorySelect && key.sequence === 'o') {
        onSelectDirectory?.(directory)
        onClose()
        return
      }
      if (key.name === 'left' || key.sequence === 'h' || key.name === 'backspace') {
        if (previewExpanded) setPreviewExpanded(false)
        else goParent()
        return
      }
      // In folder-picker mode l/→ still descends so subfolders stay reachable;
      // Enter is reserved for choosing the highlighted directory.
      if (key.name === 'right' || key.sequence === 'l') {
        if (directorySelect) navigateInto()
        else enterSelected()
        return
      }
      if (key.name === 'return') {
        enterSelected()
        return
      }
      const direction = key.name === 'up' || key.sequence === 'k' ? -1 : key.name === 'down' || key.sequence === 'j' ? 1 : 0
      if (direction !== 0) {
        const step = velocityScrollStep(direction)
        if (previewFocused) previewScrollRef.current?.scrollBy(direction * step)
        else setCursor((value) => Math.max(0, Math.min(filteredEntries.length - 1, value + direction * step)))
        return
      }
      if (key.ctrl && key.name === 'u') previewScrollRef.current?.scrollBy(-10)
      if (key.ctrl && key.name === 'd') previewScrollRef.current?.scrollBy(10)
      if (key.sequence === 'g') previewFocused ? previewScrollRef.current?.scrollTo(0) : setCursor(0)
      if (key.sequence === 'G')
        previewFocused ? previewScrollRef.current?.scrollTo(Number.MAX_SAFE_INTEGER) : setCursor(Math.max(0, filteredEntries.length - 1))
    },
    [
      directory,
      directorySelect,
      enterSelected,
      filterMode,
      filteredEntries.length,
      goParent,
      navigateInto,
      onClose,
      onEditPath,
      onSelectDirectory,
      onToggleVelocityScroll,
      preview,
      previewExpanded,
      previewFocused,
      selectedEntry,
      velocityScrollStep,
    ],
  )

  useEffect(() => {
    onKeyHandlerReady(handleKey)
  }, [handleKey, onKeyHandlerReady])

  // Docked the panel already reserves its own margins, so the popover fills the
  // box it is given; floating it insets by the scrim's 2-cell gutter.
  const popW = docked ? Math.max(40, width) : Math.max(72, width - 4)
  const popH = docked ? Math.max(12, height) : Math.max(18, height - 4)
  // Three columns do not fit a narrow dock. The parent listing is the one that
  // can go — it is reachable with `h` — leaving the listing and the preview.
  const narrow = popW < 72
  const leftW = narrow ? 0 : Math.max(20, Math.floor((popW - 2) * 0.22))
  const middleW = narrow ? Math.max(16, Math.floor((popW - 2) * 0.46)) : Math.max(26, Math.floor((popW - 2) * 0.34))
  const previewW = previewExpanded ? popW - 2 : Math.max(12, popW - 2 - leftW - middleW)
  const contentH = popH - 6
  const parentPath = dirname(directory)
  const hoverProps = (entry: FileEntry) => ({
    onMouse: actionPointer,
    onMouseOver: () => hovered.set(entry),
    onMouseOut: () => hovered.set((current) => (current === entry ? null : current)),
  })
  useEffect(() => hovered.set(null), [hovered, directory, previewExpanded, filteredEntries, selectedEntry])

  // The leading `/` is drawn separately; the root itself adds no segment (as
  // `[directory]` it rendered `///`).
  const parentSegments = directory.split('/').filter(Boolean)
  const lineNumberWidth = preview.kind === 'text' ? String(preview.lines.length).length : 1
  const previewFiletype = preview.kind === 'text' ? detectCodeFiletypeFromPath(selectedEntry?.path) : undefined
  const previewContent = preview.kind === 'text' ? preview.lines.join('\n') : ''

  return (
    <box
      position={docked ? undefined : 'absolute'}
      top={docked ? undefined : Math.max(0, Math.floor((height - popH) / 2))}
      left={docked ? undefined : Math.max(0, Math.floor((width - popW) / 2))}
      width={popW}
      height={popH}
      zIndex={docked ? undefined : 50}
      border
      borderStyle="rounded"
      // Docked, the window frame is the border: this one stays for the layout
      // inside it, which counts it, but is drawn in the background and untitled.
      borderColor={docked ? theme.surface : theme.cyan}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={docked ? undefined : directorySelect ? ' Choose ' : ' Files '}
      titleColor={theme.cyan}
    >
      {!docked && onDetach && !directorySelect ? <PopoverDetachButton theme={theme} onPress={onDetach} /> : null}
      <box height={1} paddingX={1} backgroundColor={theme.surface2} flexDirection="row" overflow="hidden">
        <text
          id="files-root"
          fg={theme.dim}
          selectable={false}
          onMouseDown={(event) => {
            if (event.button === 0) {
              event.stopPropagation()
              browseDirectory('/')
            }
          }}
        >
          /
        </text>
        {parentSegments.map((segment, index) => (
          <text
            key={`${segment}:${index}`}
            id={`files-ancestor:${index}`}
            flexShrink={0}
            selectable={false}
            wrapMode="none"
            fg={index === parentSegments.length - 1 ? theme.cyan : theme.muted}
            onMouseDown={(event) => {
              if (event.button === 0) {
                event.stopPropagation()
                browseDirectory('/' + parentSegments.slice(0, index + 1).join('/'))
              }
            }}
          >{`${segment}/`}</text>
        ))}
      </box>
      <box flexDirection="row" height={contentH}>
        {!previewExpanded && !narrow ? (
          <box width={leftW} border borderStyle="single" borderColor={theme.border} title=" Parent " flexDirection="column">
            <text fg={theme.dim} truncate wrapMode="none" width={leftW - 2}>
              {parentPath}
            </text>
            <scrollbox id="files-parent-scroll" ref={parentScrollRef} scrollY style={{ height: contentH - 3 }}>
              <WindowedRows rows={parentEntries} height={contentH} scrollRef={parentScrollRef}>
                {(entry) => {
                  const selected = entry.path === directory
                  const icon = entryIcon(entry)
                  return (
                    <SpanText
                      key={entry.path}
                      id={`files-parent:${entry.name}`}
                      {...hoverProps(entry)}
                      width={leftW - 3}
                      truncate
                      selectable={false}
                      wrapMode="none"
                      onMouseDown={(event) => {
                        if (event.button !== 0) return
                        event.stopPropagation()
                        if (entry.kind === 'directory') browseDirectory(entry.path)
                        else browseDirectory(parentPath, entry.path)
                      }}
                    >
                      <span fg={selected ? theme.cyan : theme.dim}>{`${selected ? '›' : ' '} `}</span>
                      <span fg={iconColor(icon, theme)}>{`${icon.glyph} `}</span>
                      <span fg={selected ? theme.text : entry.kind === 'directory' ? theme.cyan : theme.muted}>{entry.name}</span>
                    </SpanText>
                  )
                }}
              </WindowedRows>
            </scrollbox>
          </box>
        ) : null}
        {!previewExpanded ? (
          <box
            width={middleW}
            onMouseDown={(event) => {
              if (event.button === 0) setPreviewFocused(false)
            }}
            border
            borderStyle="single"
            borderColor={!previewFocused ? theme.cyan : theme.border}
            title={` ${filteredEntries.length} items `}
          >
            {loading ? (
              <text fg={theme.dim}>Loading…</text>
            ) : (
              <scrollbox id="files-list-scroll" scrollY ref={listScrollRef} style={{ height: contentH - 2 }}>
                <WindowedRows rows={filteredEntries} height={contentH} scrollRef={listScrollRef}>
                  {(entry, index) => {
                    const selected = index === cursor
                    const meta = entry.kind === 'directory' ? '' : formatSize(entry.size)
                    const nameWidth = Math.max(4, middleW - meta.length - 7)
                    const icon = entryIcon(entry)
                    return (
                      <box
                        key={entry.path}
                        id={`files-entry:${entry.name}`}
                        {...hoverProps(entry)}
                        height={1}
                        flexShrink={0}
                        flexDirection="row"
                        backgroundColor={selected ? theme.surface3 : undefined}
                        onMouseDown={(event) => {
                          if (event.button === 0) {
                            event.stopPropagation()
                            clickEntry(entry, index)
                          }
                        }}
                      >
                        <SpanText width={nameWidth + 4} truncate wrapMode="none" selectable={false}>
                          <span fg={selected ? theme.cyan : theme.dim}>{`${selected ? '›' : ' '} `}</span>
                          <span fg={iconColor(icon, theme)}>{`${icon.glyph} `}</span>
                          <span fg={selected ? theme.text : entry.kind === 'directory' ? theme.cyan : theme.text}>{entry.name}</span>
                        </SpanText>
                        <box flexGrow={1} />
                        <text fg={theme.dim} selectable={false}>
                          {meta}
                        </text>
                      </box>
                    )
                  }}
                </WindowedRows>
              </scrollbox>
            )}
          </box>
        ) : null}
        <box
          id="files-preview"
          width={previewW}
          onMouseDown={(event) => {
            if (event.button === 0) setPreviewFocused(true)
          }}
          onMouseScroll={() => setPreviewFocused(true)}
          border
          borderStyle="single"
          borderColor={previewFocused ? theme.cyan : theme.border}
          title={` ${fitText(selectedEntry?.name ?? 'Preview', previewW - 6)} `}
        >
          {previewLoading ? (
            <text fg={theme.dim}>Loading preview…</text>
          ) : preview.kind === 'directory' ? (
            <scrollbox id="files-preview-scroll" scrollY ref={previewScrollRef} style={{ height: contentH - 2 }}>
              <WindowedRows rows={preview.entries} height={contentH} scrollRef={previewScrollRef}>
                {(entry) => {
                  const icon = entryIcon(entry)
                  return (
                    <SpanText
                      key={entry.path}
                      id={`files-preview-entry:${entry.name}`}
                      {...hoverProps(entry)}
                      width={previewW - 3}
                      truncate
                      wrapMode="none"
                      selectable={false}
                      onMouseDown={(event) => {
                        if (event.button !== 0 || !selectedEntry) return
                        event.stopPropagation()
                        browseDirectory(selectedEntry.path, entry.path)
                      }}
                    >
                      <span fg={iconColor(icon, theme)}>{`${icon.glyph} `}</span>
                      <span fg={entry.kind === 'directory' ? theme.cyan : theme.muted}>{entry.name}</span>
                    </SpanText>
                  )
                }}
              </WindowedRows>
            </scrollbox>
          ) : preview.kind === 'text' ? (
            (() => {
              const totalLines = preview.lines.length
              const windowStart = Math.min(previewWindowStart, Math.max(0, totalLines - PREVIEW_WINDOW_LINES))
              const windowEnd = Math.min(windowStart + PREVIEW_WINDOW_LINES, totalLines)
              const windowLines = preview.lines.slice(windowStart, windowEnd)
              const windowContent = windowLines.join('\n')
              const topSpacerH = windowStart
              const bottomSpacerH = totalLines - windowEnd

              return (
                <scrollbox id="files-preview-scroll" scrollY ref={previewScrollRef} style={{ height: contentH - 2 }}>
                  <box flexDirection="row">
                    <box width={lineNumberWidth + 1} flexDirection="column">
                      <box height={topSpacerH} />
                      {windowLines.map((_, index) => (
                        <text key={windowStart + index} fg={theme.dim} wrapMode="none">
                          {`${String(windowStart + index + 1).padStart(lineNumberWidth)} `}
                        </text>
                      ))}
                      <box height={bottomSpacerH} />
                    </box>
                    {previewFiletype ? (
                      <box flexGrow={1} flexDirection="column">
                        <box height={topSpacerH} />
                        <code
                          treeSitterClient={displayHighlightClient}
                          content={windowContent}
                          filetype={previewFiletype}
                          syntaxStyle={syntaxStyle}
                          drawUnstyledText={true}
                          selectable
                          style={{ height: windowLines.length }}
                          width={Math.max(12, previewW - lineNumberWidth - 4)}
                        />
                        <box height={bottomSpacerH} />
                      </box>
                    ) : (
                      <box flexGrow={1} flexDirection="column">
                        <box height={topSpacerH} />
                        {windowLines.map((line, index) => (
                          <text key={windowStart + index} fg={theme.text} wrapMode="none" selectable>
                            {fitText(line.replace(/\t/g, '  '), previewW - lineNumberWidth - 4)}
                          </text>
                        ))}
                        <box height={bottomSpacerH} />
                      </box>
                    )}
                  </box>
                  {preview.truncated ? <text fg={theme.amber}>… preview truncated</text> : null}
                </scrollbox>
              )
            })()
          ) : preview.kind === 'binary' ? (
            <box padding={1} flexDirection="column">
              <text fg={theme.violet}>Binary preview</text>
              <text fg={theme.muted}>{preview.extension}</text>
              <text fg={theme.dim}>{formatSize(preview.size)}</text>
            </box>
          ) : (
            <text fg={preview.kind === 'error' ? theme.red : theme.dim}>{preview.message}</text>
          )}
        </box>
      </box>
      <box height={1} flexShrink={0} flexDirection="row" paddingX={1} backgroundColor={theme.surface2}>
        {(
          [
            ['parent', ' ↑ ', goParent],
            ['open', directorySelect ? ' Choose ' : ' Open ', () => (directorySelect ? enterSelected() : selectedEntry && activateMouseEntry(selectedEntry))],
            ...(directorySelect
              ? ([
                  [
                    'choose-here',
                    ' Here ',
                    () => {
                      onSelectDirectory?.(directory)
                      onClose()
                    },
                  ],
                ] as const)
              : []),
            ['hidden', showHidden ? ' .* ' : ' . ', () => setShowHidden((value) => !value)],
            ['sort', ' ⇅ ', () => setSortMode((value) => (value === 'name' ? 'modified' : value === 'modified' ? 'size' : 'name'))],
            ['refresh', ' ↻ ', () => setRefreshVersion((value) => value + 1)],
            [
              'expand',
              previewExpanded ? ' ↙ ' : ' ⤢ ',
              () => {
                setPreviewExpanded((value) => !value)
                setPreviewFocused(true)
              },
            ],
            ['close', ' × ', onClose],
          ] as const
        ).map(([id, label, action]) => (
          <box
            key={id}
            id={`files-action:${id}`}
            width={label.length}
            flexShrink={0}
            onMouseDown={(event) => {
              if (event.button === 0) {
                event.stopPropagation()
                action()
              }
            }}
          >
            <text fg={theme.cyan} selectable={false} wrapMode="none">
              {label}
            </text>
          </box>
        ))}
      </box>
      <box height={1} paddingX={1} backgroundColor={theme.surface2}>
        <SpanText wrapMode="none">
          <span fg={filterMode ? theme.amber : theme.cyan}>{filterMode ? `/${filter}` : 'j/k'}</span>
          <span fg={theme.muted}>
            {filterMode
              ? '  type to filter · enter accept · esc clear'
              : directorySelect
                ? ` move  l open  enter choose dir  o choose here  / filter  . hidden  q cancel`
                : ` move  h/l open  / filter  . hidden  s sort  tab preview  e ${previewExpanded ? 'restore' : 'expand'}  E edit  V velocity  q close`}
          </span>
          {!filterMode ? (
            <span fg={velocityScrollEnabled ? theme.green : theme.dim}>{`  [${sortMode} · vel ${velocityScrollEnabled ? 'on' : 'off'}]`}</span>
          ) : null}
        </SpanText>
      </box>
      <box height={1} paddingX={1}>
        {drawn([hovered], () => {
          const pointed = hovered.get()
          const statusEntry = pointed ?? selectedEntry
          return (
            <text id="files-path" fg={pointed ? theme.cyan : theme.dim} wrapMode="none" truncate width={popW - 4}>
              {statusEntry ? statusEntry.path + (statusEntry.kind === 'file' && !pointed ? `  ${formatSize(statusEntry.size)}` : '') : 'No selection'}
            </text>
          )
        })}
      </box>
    </box>
  )
}
