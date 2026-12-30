/** @jsxImportSource @opentui/react */
import { WindowedRows } from '../../../tui/opentui/shell/sdk'
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ScrollBoxRenderable, TextareaRenderable } from '@opentui/core'
import type { GitPopoverProps, GitKeyEvent } from './GitPopover'
import { useGitWorkspace } from '../../../lib/git/useGitWorkspace'
import { localWorkspaceTransport } from '../../../lib/git/workspaceService'
import { filesForSide, patchRows } from '../../../lib/git/workspaceTypes'
import { readCommitDraft, writeCommitDraft } from '../../../lib/git/commitDraft'
import { isConflictEntry, renameOriginLabel } from '../../../lib/gitWorkspaceStatus'
import { GitDivider } from './GitDivider'
import { GitWorkflowMenu } from './GitWorkflowMenu'
import { GitConflictEditor } from './GitConflictEditor'
import type { WorkspaceSnapshot } from '../../../lib/git/workspaceTypes'
import type { WorkflowContext } from '../../../lib/git/workflowMenu'
import { prepareGitFileTree, gitFileTreeDirectories, DiffCodeText, useWindowVisible } from '../../../tui/opentui/shell/sdkDiff'
import { PopoverDetachButton, popoverRootProps, useTuiIcons } from '../../../tui/opentui/shell/sdk'

type Section = 'files' | 'branches' | 'commits' | 'stashes'
export function GitWorkspace({
  cwd,
  theme,
  width,
  height,
  docked,
  zIndex = 50,
  onClose,
  onReview,
  onKeyHandlerReady,
  onKeyCaptureChange,
  onDetach,
  embedded = false,
  startCompose = false,
  onRepositoryChange,
  onBusyChange,
  refreshRevision,
  focused = true,
}: GitPopoverProps & { onReview: () => void; startCompose?: boolean }) {
  const visible = useWindowVisible()
  const icons = useTuiIcons()
  const root = cwd || process.cwd(),
    workspace = useGitWorkspace(root, localWorkspaceTransport, { active: visible, refreshRevision, navigationDelayMs: 65 })
  const { snapshot, side, files, path, preview, busy, selected, commitPreview } = workspace
  const [section, setSection] = useState<Section>('files')
  const [remoteBranches, setRemoteBranches] = useState(false)
  const branchList = remoteBranches ? (snapshot?.remoteBranches.map((branch) => branch.name) ?? []) : (snapshot?.branches ?? [])
  const [cursor, setCursor] = useState(0)
  const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(() => new Set())
  const [treePath, setTreePath] = useState<string | null>(null)
  const fileScroll = useRef<ScrollBoxRenderable>(null)
  const fileTree = useMemo(() => prepareGitFileTree(files), [files])
  const fileNodes = useMemo(() => {
    const expanded = gitFileTreeDirectories(files)
    for (const dir of collapsedDirs) expanded.delete(dir)
    return fileTree.visibleNodes(expanded)
  }, [files, fileTree, collapsedDirs])
  const treeIndex = Math.max(
    0,
    fileNodes.findIndex((node) => node.path === (treePath ?? path)),
  )
  const treeNode = fileNodes[treeIndex]
  useEffect(() => {
    setTreePath(null)
    setCollapsedDirs(new Set())
  }, [root, side])
  useEffect(() => {
    if (treePath && !fileNodes.some((node) => node.path === treePath)) setTreePath(null)
  }, [fileNodes, treePath])
  useEffect(() => {
    const scroll = fileScroll.current
    if (!scroll) return
    const top = scroll.scrollTop,
      height = scroll.viewport.height
    if (treeIndex < top) scroll.scrollTo(treeIndex)
    else if (treeIndex >= top + height) scroll.scrollTo(Math.max(0, treeIndex - height + 1))
  }, [treeIndex, fileNodes])
  const selectFileNode = useCallback(
    (index: number) => {
      const node = fileNodes[index]
      if (!node) return
      setSection('files')
      setFocus('list')
      setInspection(null)
      setTreePath(node.path)
      if (node.kind === 'file') workspace.setPath(node.path)
    },
    [fileNodes, workspace.setPath],
  )
  const toggleDirectory = useCallback(
    (node = treeNode) => {
      if (node?.kind !== 'dir') return
      setCollapsedDirs((previous) => {
        const next = new Set(previous)
        for (const dir of node.chainPaths) {
          if (node.expanded) next.add(dir)
          else next.delete(dir)
        }
        return next
      })
    },
    [treeNode],
  )
  const [diffCursor, setDiffCursor] = useState(0)
  const [anchor, setAnchor] = useState<number | null>(null)
  const [focus, setFocus] = useState<'list' | 'diff' | 'compose' | 'confirm'>(startCompose ? 'compose' : 'list')
  useEffect(() => {
    if (startCompose) setFocus('compose')
  }, [startCompose])
  // The parent already owns the opening snapshot. Notify it only when
  // staging or an external refresh actually changes this repository.
  const previousSnapshot = useRef<WorkspaceSnapshot | null>(null)
  useEffect(() => {
    const previous = previousSnapshot.current
    previousSnapshot.current = snapshot
    if (
      previous &&
      snapshot &&
      previous.root === snapshot.root &&
      (previous.revision !== snapshot.revision || previous.workflowRevision !== snapshot.workflowRevision || previous.head !== snapshot.head)
    )
      onRepositoryChange?.()
  }, [snapshot, onRepositoryChange])
  useEffect(() => {
    onBusyChange?.(busy)
    return () => onBusyChange?.(false)
  }, [busy, onBusyChange])
  const [message, setMessage] = useState(() => readCommitDraft(root))
  const [amend, setAmend] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [inspection, setInspection] = useState<{ kind: 'branch' | 'remote-branch' | 'commit' | 'stash'; ref: string; label: string; selector?: string } | null>(
    null,
  )
  const [content, setContent] = useState('')
  const [pan, setPan] = useState(0)
  const [workflowTarget, setWorkflowTarget] = useState<{
    snapshot: WorkspaceSnapshot
    context: WorkflowContext
    path: string | null
    initialChoice?: string
  } | null>(null)
  const [conflictPath, setConflictPath] = useState<string | null>(null)
  const workflowKey = useRef<(key: GitKeyEvent) => boolean | void>(() => {})
  const openActions = useCallback(() => {
    if (snapshot) {
      setConflictPath(null)
      setWorkflowTarget({ snapshot, context: inspection, path })
    }
  }, [snapshot, inspection, path])
  // A paused merge/rebase/etc.: walk the conflicted files, then continue or abort — the same path the web banner takes.
  const conflicted = useMemo(() => snapshot?.files.filter((file) => file.conflict).map((file) => file.path) ?? [], [snapshot?.files])
  const openOperation = useCallback(
    (initialChoice: 'operation-continue' | 'operation-abort') => {
      if (snapshot?.operation) {
        setConflictPath(null)
        setWorkflowTarget({ snapshot, context: null, path: null, initialChoice })
      }
    },
    [snapshot],
  )
  // Accept (stage / unstage) or reject (discard) the hunk under the diff cursor; discard asks twice.
  const [armedDiscard, setArmedDiscard] = useState(false)
  const closeAction = useCallback(() => {
    setWorkflowTarget(null)
    setConflictPath(null)
    setInspection(null)
    setSection('files')
    setFocus('list')
  }, [])
  const editor = useRef<TextareaRenderable | null>(null)
  useEffect(() => {
    if (editor.current && editor.current.plainText !== message) editor.current.setText(message)
  }, [message])
  const popW = Math.max(20, docked ? width : width - 2),
    popH = Math.max(8, docked ? height : height - 2)
  const [filePaneWidth, setFilePaneWidth] = useState<number | null>(null)
  const narrow = popW < 72
  const leftW = narrow ? 0 : Math.max(24, Math.min(filePaneWidth ?? Math.min(46, Math.floor(popW * 0.32)), Math.floor(popW * 0.65), popW - 24))
  const rightW = Math.max(12, popW - leftW - 3)
  const currentPatch = commitPreview ? commitPreview.patch : inspection ? content : (preview?.patch ?? '')
  const rows = useMemo(
    () => (commitPreview || inspection ? patchRows(currentPatch) : workspace.rows),
    [commitPreview, inspection, currentPatch, workspace.rows],
  )
  const compose = focus === 'compose' || Boolean(commitPreview)
  const footerRows = workspace.error ? 2 : 1
  const viewH = Math.max(1, popH - 14 - footerRows)
  const visibleStart = Math.max(0, Math.min(diffCursor - Math.floor(viewH / 2), rows.length - viewH))
  useEffect(() => {
    const timer = setTimeout(() => writeCommitDraft(root, message), 200)
    return () => clearTimeout(timer)
  }, [root, message])
  useEffect(() => {
    setDiffCursor(
      Math.max(
        0,
        patchRows(commitPreview?.patch ?? preview?.patch ?? '').findIndex((row) => row.text.startsWith('@@ ')),
      ),
    )
    setAnchor(null)
    setPan(0)
  }, [preview, inspection, commitPreview])
  useEffect(() => {
    let live = true
    setContent('Loading…')
    if (inspection)
      void localWorkspaceTransport
        .inspect(root, inspection.kind, inspection.ref)
        .then((value) => {
          if (live) setContent(value || 'No differences from HEAD.')
        })
        .catch((error) => {
          if (live) setContent(String(error))
        })
    return () => {
      live = false
    }
  }, [root, inspection])
  useLayoutEffect(() => {
    onKeyCaptureChange?.(Boolean(visible && focused && (compose || workflowTarget || conflictPath)))
    return () => onKeyCaptureChange?.(false)
  }, [visible, focused, compose, workflowTarget, conflictPath, onKeyCaptureChange])
  const selectItem = useCallback(
    (nextSection: Section, index: number) => {
      setSection(nextSection)
      setCursor(index)
      setFocus('list')
      if (nextSection === 'files') {
        selectFileNode(index)
        return
      }
      if (nextSection === 'branches' && branchList[index])
        setInspection({ kind: remoteBranches ? 'remote-branch' : 'branch', ref: branchList[index]!, label: branchList[index]! })
      if (nextSection === 'commits' && snapshot?.commits[index])
        setInspection({ kind: 'commit', ref: snapshot.commits[index]!.sha, label: snapshot.commits[index]!.subject })
      if (nextSection === 'stashes' && snapshot?.stashes[index])
        setInspection({ kind: 'stash', ref: snapshot.stashes[index]!.sha, label: snapshot.stashes[index]!.label, selector: snapshot.stashes[index]!.selector })
    },
    [selectFileNode, snapshot, branchList, remoteBranches],
  )
  const submit = useCallback(async () => {
    if (!message.trim()) return
    if (await workspace.commit(message, amend)) {
      setMessage('')
      writeCommitDraft(root, '')
      setAmend(false)
      setFocus('list')
    }
  }, [workspace.commit, message, amend, root])
  const reviewCommit = useCallback(async () => {
    const draft = editor.current?.plainText ?? message
    if (!draft.trim() || reviewing) return
    setMessage(draft)
    setReviewing(true)
    try {
      if (await workspace.prepareCommit()) {
        setInspection(null)
        setDiffCursor(0)
        setPan(0)
        setAnchor(null)
        setFocus('confirm')
      }
    } finally {
      setReviewing(false)
    }
  }, [message, reviewing, workspace.prepareCommit])
  const handleKey = useCallback(
    (key: GitKeyEvent) => {
      if (workflowTarget || conflictPath) return workflowKey.current(key)
      if (busy) return
      if (key.sequence !== 'D') setArmedDiscard(false)
      if (commitPreview) {
        if (key.name === 'escape') {
          workspace.closeCommit()
          setFocus('compose')
        } else if (key.name === 'return') void submit()
        return
      }
      if (focus === 'compose') {
        if (key.name === 'escape') {
          writeCommitDraft(root, message)
          setFocus('list')
          return
        } else if (key.ctrl && (key.name === 'return' || key.name === 's')) {
          void reviewCommit()
          return
        }
        return false
      }
      if (key.sequence === ':' || key.sequence === '?') {
        if (!snapshot) return false
        openActions()
        return
      }
      if (key.sequence === 'n' && snapshot?.operation && conflicted.length > 0) {
        workspace.setPath(conflicted[0]!)
        setConflictPath(conflicted[0]!)
        return
      }
      if (key.sequence === 'C' && snapshot?.operation && conflicted.length === 0 && snapshot.operation !== 'bisect') {
        openOperation('operation-continue')
        return
      }
      if (key.sequence === 'X' && snapshot?.operation && snapshot.operation !== 'bisect') {
        openOperation('operation-abort')
        return
      }
      if ((key.sequence === 'S' || key.sequence === 'D') && focus === 'diff' && !inspection && !commitPreview && path) {
        const row = rows[diffCursor]
        const indices = row ? rows.filter((item) => item.hunk === row.hunk && item.changed).map((item) => item.index) : []
        if (indices.length === 0) return
        if (key.sequence === 'S') {
          setArmedDiscard(false)
          void workspace.actOnLines('patch', indices)
          return
        }
        const tracked = snapshot?.files.some((file) => file.path === path && file.x !== '?' && !file.conflict)
        if (side !== 'unstaged' || !tracked) return
        if (armedDiscard) {
          setArmedDiscard(false)
          void workspace.actOnLines('discard', indices)
        } else setArmedDiscard(true)
        return
      }
      if (key.sequence === 'f' && path && snapshot?.files.some((file) => file.path === path && file.conflict)) {
        setConflictPath(path)
        return
      }
      if (key.name === 'escape') {
        onClose()
        return
      }
      if (embedded && ['3', '4', '5', 'B'].includes(key.sequence)) return
      if (key.sequence === 'B') {
        const next = remoteBranches ? snapshot?.branches[0] : snapshot?.remoteBranches[0]?.name
        setRemoteBranches((value) => !value)
        setSection('branches')
        setCursor(0)
        setInspection(next ? { kind: remoteBranches ? 'branch' : 'remote-branch', ref: next, label: next } : null)
        return
      }
      if (key.sequence === 'G') {
        onReview()
        return
      }
      if (key.sequence === 'r') {
        void workspace.refresh()
        return
      }
      if (key.sequence === 'c') {
        setFocus('compose')
        return
      }
      if (key.sequence === 'A' && snapshot?.head) {
        setAmend((value) => !value)
        if (!message) setMessage(snapshot.lastMessage)
        setFocus('compose')
        return
      }
      if (key.sequence === 't') {
        workspace.setSide(side === 'staged' ? 'unstaged' : 'staged')
        setInspection(null)
        setSection('files')
        setCursor(0)
        return
      }
      const sectionFor = { '1': 'files', '2': 'files', '3': 'branches', '4': 'commits', '5': 'stashes' } as const
      if (key.sequence in sectionFor) {
        selectItem(sectionFor[key.sequence as keyof typeof sectionFor], 0)
        return
      }
      if (key.name === 'tab') {
        setFocus((value) => (value === 'diff' ? 'list' : 'diff'))
        return
      }
      if (key.sequence === 'v' && focus === 'diff') {
        setAnchor((value) => (value === null ? diffCursor : null))
        return
      }
      if ((key.sequence === 'a' || key.sequence === ' ') && focus === 'diff' && !inspection) {
        const row = rows[diffCursor]
        const indices =
          key.sequence === 'a'
            ? rows.filter((item) => row && item.hunk === row.hunk && item.changed).map((item) => item.index)
            : rows
                .filter(
                  (item) =>
                    item.changed && item.index >= Math.min(anchor ?? diffCursor, diffCursor) && item.index <= Math.max(anchor ?? diffCursor, diffCursor),
                )
                .map((item) => item.index)
        workspace.toggleLines(indices)
        setAnchor(null)
        return
      }
      if (key.sequence === 's' && focus === 'diff' && !inspection) {
        void workspace.stageSelection()
        return
      }
      if (key.sequence === ' ' && focus === 'list' && section === 'files') {
        if (treeNode?.kind === 'file') void workspace.stageFiles([treeNode.path])
        else toggleDirectory()
        return
      }
      if (key.sequence === 'a' && focus === 'list' && section === 'files') {
        void workspace.stageFiles(files.map((file) => file.path))
        return
      }
      if (focus === 'list' && section === 'files') {
        if (key.name === 'return' && treeNode?.kind === 'dir') {
          toggleDirectory()
          return
        }
        if (key.name === 'left' || key.sequence === 'h') {
          if (treeNode?.kind === 'dir' && treeNode.expanded) toggleDirectory()
          else if (treeNode && treeNode.depth > 0) {
            for (let index = treeIndex - 1; index >= 0; index--) {
              if (fileNodes[index]?.kind === 'dir' && fileNodes[index]!.depth < treeNode.depth) {
                selectFileNode(index)
                break
              }
            }
          }
          return
        }
        if (key.name === 'right' || key.sequence === 'l') {
          if (treeNode?.kind === 'dir') {
            if (!treeNode.expanded) toggleDirectory()
            else selectFileNode(treeIndex + 1)
          } else setFocus('diff')
          return
        }
      }
      if (key.name === 'return') {
        setFocus('diff')
        return
      }
      if (key.name === 'left' || key.sequence === 'h') {
        setPan((value) => Math.max(0, value - 8))
        return
      }
      if (key.name === 'right' || key.sequence === 'l') {
        setPan((value) => value + 8)
        return
      }
      const delta =
        key.name === 'down' || key.sequence === 'j'
          ? 1
          : key.name === 'up' || key.sequence === 'k'
            ? -1
            : key.name === 'pagedown'
              ? viewH
              : key.name === 'pageup'
                ? -viewH
                : 0
      if (delta) {
        if (focus === 'diff') {
          if (key.shift && anchor === null) setAnchor(diffCursor)
          setDiffCursor((value) => Math.max(0, Math.min(rows.length - 1, value + delta)))
        } else if (section === 'files') selectFileNode(Math.max(0, Math.min(fileNodes.length - 1, treeIndex + delta)))
        else {
          const count = section === 'branches' ? branchList.length : section === 'commits' ? (snapshot?.commits.length ?? 0) : (snapshot?.stashes.length ?? 0)
          selectItem(section, Math.max(0, Math.min(count - 1, cursor + delta)))
        }
      }
    },
    [
      fileNodes,
      treeIndex,
      treeNode,
      selectFileNode,
      toggleDirectory,
      workflowTarget,
      conflictPath,
      openActions,
      busy,
      focus,
      workspace,
      root,
      message,
      submit,
      reviewCommit,
      onClose,
      onReview,
      snapshot,
      embedded,
      side,
      selectItem,
      diffCursor,
      anchor,
      rows,
      section,
      files,
      path,
      viewH,
      cursor,
      branchList,
      remoteBranches,
      conflicted,
      openOperation,
      armedDiscard,
      commitPreview,
    ],
  )
  useEffect(() => {
    onKeyHandlerReady(handleKey)
  }, [handleKey, onKeyHandlerReady])
  const sidebarH = Math.max(1, popH - 6)
  const overviewH = Math.max(2, Math.floor((sidebarH - 5) / 5))
  const fileH = Math.max(2, sidebarH - 5 - overviewH * 3)
  const listSection = (kind: Section, title: string, labels: string[], budget: number) => {
    const index =
      kind === 'files'
        ? Math.max(
            0,
            files.findIndex((file) => file.path === path),
          )
        : section === kind
          ? cursor
          : 0
    const start = Math.max(0, index - Math.floor((budget - 1) / 2))
    return (
      <box key={kind} height={budget} flexShrink={0} flexDirection="column" border={['bottom']} borderColor={theme.border}>
        <box height={1} onMouseDown={() => selectItem(kind, 0)} backgroundColor={section === kind && focus === 'list' ? theme.surface3 : undefined}>
          <text fg={section === kind ? theme.cyan : theme.muted} wrapMode="none">
            {title} ({labels.length})
          </text>
        </box>
        {labels.slice(start, start + Math.max(0, budget - 2)).map((label, offset) => (
          <box
            key={start + offset}
            height={1}
            flexShrink={0}
            backgroundColor={section === kind && index === start + offset ? theme.surface3 : undefined}
            onMouseDown={(event) => {
              if (event.button === 0) {
                event.stopPropagation()
                selectItem(kind, start + offset)
              }
            }}
          >
            <text fg={section === kind && index === start + offset ? theme.cyan : theme.text} wrapMode="none">
              {label}
            </text>
          </box>
        ))}
        {labels.length === 0 ? <text fg={theme.dim}>empty</text> : null}
      </box>
    )
  }
  const mouseAction = (id: string, label: string, action: () => void, enabled = true) => (
    <box
      id={id}
      flexShrink={0}
      onMouseDown={(event) => {
        if (event.button !== 0) return
        event.stopPropagation()
        if (!busy && enabled) action()
      }}
    >
      <text fg={!busy && enabled ? theme.cyan : theme.dim} wrapMode="none">{`[${label}] `}</text>
    </box>
  )
  const firstDiffRow = Math.min(Math.max(0, diffCursor), rows.length - 1)
  return (
    <box
      {...popoverRootProps(Boolean(docked), { top: 1, left: 1, width: popW, height: popH }, zIndex)}
      {...(docked ? {} : { border: true, borderColor: theme.border2 })}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={docked ? undefined : ' Git workspace '}
      titleColor={theme.cyan}
    >
      {!docked && onDetach ? <PopoverDetachButton theme={theme} onPress={onDetach} /> : null}
      <box height={1} paddingX={1} flexDirection="row" flexShrink={0}>
        <text
          fg={theme.green}
          wrapMode="none"
        >{`${icons.nerd ? `${icons.icon('branch', '')} ` : ''}${snapshot?.branch ?? 'Loading…'}  ${icons.g('↑')}${snapshot?.ahead ?? 0} ${icons.g('↓')}${snapshot?.behind ?? 0} `}</text>
        <box
          onMouseDown={() => {
            if (!busy) onReview()
          }}
        >
          <text fg={theme.cyan}>[G Annotated review] </text>
        </box>
        <box
          onMouseDown={() => {
            if (!busy) openActions()
          }}
        >
          <text fg={theme.cyan}>[: Actions]</text>
        </box>
      </box>
      <box flexGrow={1} minHeight={1} flexDirection="row">
        {!narrow ? (
          <box width={leftW} flexShrink={0} flexDirection="column" paddingX={1}>
            {!embedded ? (
              <box height={3} flexShrink={0} flexDirection="column">
                <text fg={theme.cyan}>[1] Status</text>
                <text fg={snapshot?.operation ? theme.red : theme.muted} wrapMode="none">
                  {snapshot?.operation
                    ? `${snapshot.operation}${conflicted.length > 0 ? ` · ${conflicted.length} conflict${conflicted.length === 1 ? '' : 's'} · n resolve` : ' · C continue'}${snapshot.operation === 'bisect' ? '' : ' · X abort'}`
                    : (snapshot?.upstream ?? 'No upstream')}
                </text>
              </box>
            ) : null}
            <box
              height={embedded ? sidebarH : fileH}
              flexShrink={0}
              flexDirection="column"
              border={['bottom']}
              borderColor={section === 'files' ? theme.border2 : theme.border}
              backgroundColor={theme.surface2}
            >
              <box
                height={1}
                flexShrink={0}
                backgroundColor={section === 'files' ? theme.cyan : undefined}
                onMouseDown={(event) => {
                  if (event.button !== 0 || busy || commitPreview) return
                  event.stopPropagation()
                  workspace.setSide(side === 'staged' ? 'unstaged' : 'staged')
                  setInspection(null)
                  setSection('files')
                }}
              >
                <text
                  fg={section === 'files' ? theme.surface : theme.muted}
                  wrapMode="none"
                >{`[2] ${side === 'staged' ? 'Staged' : 'Unstaged'} · t switch (${files.length})`}</text>
              </box>
              <scrollbox
                id="git-workspace-files"
                ref={fileScroll}
                flexGrow={1}
                scrollY
                scrollbarOptions={{ trackOptions: { foregroundColor: theme.muted, backgroundColor: theme.surface2 } }}
              >
                <WindowedRows rows={fileNodes} height={embedded ? sidebarH : fileH} scrollRef={fileScroll}>
                  {(node, index) => {
                    const active = section === 'files' && index === treeIndex
                    const conflict = node.kind === 'file' && isConflictEntry(node.x, node.y)
                    const flags = node.kind === 'file' ? (conflict ? node.x + node.y : node.x.trim() || node.y.trim() || '??') : ''
                    const color =
                      node.kind === 'dir'
                        ? theme.muted
                        : conflict || (node.x === '?' && node.y === '?')
                          ? theme.red
                          : node.x.trim()
                            ? theme.green
                            : node.y === 'M'
                              ? theme.amber
                              : node.y === 'D'
                                ? theme.red
                                : theme.muted
                    const origin = node.kind === 'file' && node.previousPath ? ` ← ${renameOriginLabel(node.previousPath, node.path)}` : ''
                    const marker = node.kind === 'dir' ? icons.tree(node.expanded) : conflict ? flags : icons.status(flags)
                    const label = `${'  '.repeat(node.depth)}${marker} ${icons.file(node.name, node.kind === 'dir' ? 'dir' : 'file', node.kind === 'dir' && node.expanded)}${node.name}${origin}`
                    return (
                      <box
                        key={node.path}
                        height={1}
                        flexShrink={0}
                        flexDirection="row"
                        backgroundColor={active ? theme.surface3 : undefined}
                        onMouseDown={(event) => {
                          if (event.button !== 0 || busy || commitPreview) return
                          event.stopPropagation()
                          selectFileNode(index)
                          if (node.kind === 'dir') toggleDirectory(node)
                        }}
                      >
                        <text fg={theme.cyan} wrapMode="none">
                          {active ? '▎' : ' '}
                        </text>
                        <text fg={active ? theme.text : color} wrapMode="none">
                          {label}
                        </text>
                      </box>
                    )
                  }}
                </WindowedRows>
                {files.length === 0 ? <text fg={theme.dim}>empty</text> : null}
              </scrollbox>
            </box>
            {!embedded ? (
              <>
                {listSection(
                  'branches',
                  remoteBranches ? '[3] Remotes · B local' : '[3] Branches · B remotes',
                  branchList.map((branch) => `${branch === snapshot?.branch ? `${icons.g('●')} ` : icons.nerd ? `${icons.icon('branch', '')} ` : ''}${branch}`),
                  overviewH,
                )}
                {listSection(
                  'commits',
                  '[4] Commits',
                  snapshot?.commits.map((commit) => `${icons.nerd ? `${icons.icon('commit', '')} ` : ''}${commit.sha.slice(0, 7)} ${commit.subject}`) ?? [],
                  overviewH,
                )}
                {listSection(
                  'stashes',
                  '[5] Stashes',
                  snapshot?.stashes.map((stash) => `${icons.nerd ? `${icons.icon('stash', '')} ` : ''}${stash.label}`) ?? [],
                  overviewH,
                )}
              </>
            ) : null}
            <box position="absolute" top={0} right={0} width={1} height={sidebarH}>
              <GitDivider
                id="git-staging-divider"
                vertical
                width={1}
                height={sidebarH}
                size={leftW}
                theme={theme}
                onResize={(value) => setFilePaneWidth(Math.max(24, Math.min(value, Math.floor(popW * 0.65), popW - 24)))}
              />
            </box>
          </box>
        ) : null}
        <box flexGrow={1} minWidth={0} flexDirection="column">
          <box height={1} flexShrink={0} paddingX={1} flexDirection="row">
            <box flexShrink={1} minWidth={0}>
              <text fg={theme.cyan} wrapMode="none">
                {commitPreview ? `${amend ? 'Amend HEAD' : 'Commit'} · staged preview` : (inspection?.label ?? `${side}: ${path ?? 'clean'} `)}
              </text>
            </box>
            {!inspection && !commitPreview ? (
              <box
                flexShrink={0}
                onMouseDown={() => {
                  if (busy || !path) return
                  const row = rows[diffCursor]
                  const indices = row ? rows.filter((item) => item.hunk === row.hunk && item.changed).map((item) => item.index) : []
                  void workspace.actOnLines('patch', indices)
                }}
              >
                <text fg={theme.green}>{side === 'staged' ? '[S unstage hunk] ' : '[S accept hunk] '}</text>
              </box>
            ) : null}
            {!inspection && !commitPreview && side === 'unstaged' ? (
              <box
                flexShrink={0}
                onMouseDown={() => {
                  if (busy || !path) return
                  const row = rows[diffCursor]
                  const indices = row ? rows.filter((item) => item.hunk === row.hunk && item.changed).map((item) => item.index) : []
                  if (indices.length === 0) return
                  if (armedDiscard) {
                    setArmedDiscard(false)
                    void workspace.actOnLines('discard', indices)
                  } else setArmedDiscard(true)
                }}
              >
                <text fg={armedDiscard ? theme.amber : theme.red}>{armedDiscard ? '[D again to discard — cannot be undone] ' : '[D reject hunk] '}</text>
              </box>
            ) : null}
          </box>
          <box height={1} flexShrink={0} paddingX={1} flexDirection="row">
            <box
              onMouseDown={() => {
                if (!busy && !commitPreview) {
                  workspace.setSide(side === 'staged' ? 'unstaged' : 'staged')
                  setInspection(null)
                }
              }}
            >
              <text fg={theme.cyan}>[t staged/unstaged] </text>
            </box>
            <box
              onMouseDown={() => {
                if (!busy && !commitPreview) setFocus('compose')
              }}
            >
              <text fg={theme.cyan}>[c commit] </text>
            </box>
            <text fg={theme.dim} wrapMode="none">{`${selected.size} lines selected `}</text>
          </box>
          <box height={1} flexShrink={0} paddingX={1} flexDirection="row">
            {mouseAction(
              'git-stage-file',
              side === 'staged' ? 'Unstage file' : 'Stage file',
              () => {
                if (path) void workspace.stageFiles([path])
              },
              Boolean(path) && !inspection && !commitPreview,
            )}
            {mouseAction(
              'git-stage-all',
              side === 'staged' ? 'Unstage all' : 'Stage all',
              () => {
                void workspace.stageFiles(files.map((file) => file.path))
              },
              files.length > 0 && !commitPreview,
            )}
            {mouseAction(
              'git-apply-lines',
              side === 'staged' ? 'Unstage selected' : 'Stage selected',
              () => {
                void workspace.stageSelection()
              },
              selected.size > 0 && !inspection && !commitPreview,
            )}
            {mouseAction(
              'git-refresh',
              'Refresh',
              () => {
                void workspace.refresh()
              },
              !commitPreview,
            )}
            {mouseAction(
              'git-amend',
              amend ? 'Amend: on' : 'Amend',
              () => {
                setAmend((value) => !value)
                if (!message && snapshot) setMessage(snapshot.lastMessage)
                setFocus('compose')
              },
              Boolean(snapshot?.head) && !commitPreview,
            )}
          </box>
          <box
            id="git-workspace-diff"
            flexGrow={1}
            minHeight={1}
            flexDirection="column"
            overflow="hidden"
            onMouseScroll={(event) => {
              event.stopPropagation()
              if (busy) return
              const direction = event.scroll?.direction
              const amount = Math.max(3, Math.min(8, Math.round(Math.abs(event.scroll?.delta ?? 1))))
              if (direction === 'left' || direction === 'right') setPan((value) => Math.max(0, value + (direction === 'left' ? -amount : amount)))
              else if (direction === 'up' || direction === 'down')
                setDiffCursor((value) => Math.max(0, Math.min(rows.length - 1, value + (direction === 'up' ? -amount : amount))))
            }}
          >
            {rows.slice(visibleStart, visibleStart + viewH).map((row, offset) => {
              const rowIndex = visibleStart + offset,
                active = rowIndex === firstDiffRow && focus === 'diff'
              const range = anchor !== null && rowIndex >= Math.min(anchor, diffCursor) && rowIndex <= Math.max(anchor, diffCursor)
              return (
                <box
                  key={row.index}
                  height={1}
                  flexShrink={0}
                  width={rightW}
                  backgroundColor={active || range || selected.has(row.index) ? theme.surface3 : undefined}
                  onMouseDown={(event) => {
                    if (event.button !== 0 || busy || commitPreview) return
                    event.stopPropagation()
                    setFocus('diff')
                    setDiffCursor(rowIndex)
                    if (row.changed && !inspection && !commitPreview) workspace.toggleLines([row.index])
                    else if (row.text.startsWith('@@ ') && !inspection && !commitPreview)
                      workspace.toggleLines(rows.filter((item) => item.hunk === row.hunk && item.changed).map((item) => item.index))
                  }}
                >
                  <text fg={selected.has(row.index) ? theme.green : active ? theme.cyan : theme.dim} wrapMode="none">
                    {selected.has(row.index) ? '[x]' : row.changed ? '[ ]' : '   '}
                  </text>
                  <DiffCodeText
                    text={row.text || ' '}
                    columns={rightW - 3}
                    tabWidth={4}
                    wrap={false}
                    offset={pan}
                    fg={row.text.startsWith('+') ? theme.green : row.text.startsWith('-') ? theme.red : row.text.startsWith('@@') ? theme.cyan : theme.text}
                  />
                </box>
              )
            })}
            {!currentPatch ? <text fg={theme.dim}>{snapshot ? 'No changes to display.' : 'Loading…'}</text> : null}
          </box>
          <box height={7} flexShrink={0} paddingX={1} flexDirection="column">
            <text fg={theme.cyan}>{`${amend ? 'Amend HEAD' : 'Commit message'} · ${filesForSide(snapshot?.files ?? [], 'staged').length} staged files`}</text>
            {!commitPreview ? (
              <box
                height={4}
                border
                borderColor={focus === 'compose' ? theme.cyan : theme.border}
                onMouseDown={(event) => {
                  if (event.button === 0 && !busy) {
                    event.stopPropagation()
                    setFocus('compose')
                  }
                }}
              >
                <textarea
                  key={root}
                  id="git-workspace-message"
                  ref={editor}
                  focused={visible && focused && focus === 'compose'}
                  initialValue={message}
                  width="100%"
                  height="100%"
                  placeholder="Describe the staged changes…"
                  onContentChange={() => setMessage(editor.current?.plainText ?? '')}
                />
              </box>
            ) : (
              <box height={4} flexDirection="column">
                <text fg={theme.text} wrapMode="word">
                  {message}
                </text>
              </box>
            )}
            <box height={1} flexShrink={0} flexDirection="row">
              {commitPreview ? (
                <>
                  {mouseAction('git-confirm-commit', 'Confirm commit', () => {
                    void submit()
                  })}
                  {mouseAction('git-edit-message', 'Edit message', () => {
                    workspace.closeCommit()
                    setFocus('compose')
                  })}
                </>
              ) : (
                mouseAction(
                  'git-review-commit',
                  reviewing ? 'Preparing staged diff…' : 'Review staged diff',
                  () => {
                    void reviewCommit()
                  },
                  Boolean(message.trim()) && (filesForSide(snapshot?.files ?? [], 'staged').length > 0 || (amend && Boolean(snapshot?.head))),
                )
              )}
              {mouseAction('git-save-draft', 'Save draft', () => {
                writeCommitDraft(root, message)
                workspace.closeCommit()
                setFocus('list')
              })}
            </box>
            {workspace.error ? (
              <text fg={theme.red} wrapMode="none">
                {workspace.error}
              </text>
            ) : null}
          </box>
        </box>
      </box>
      {workspace.error ? (
        <box height={1} flexShrink={0} paddingX={1}>
          <text fg={theme.red} wrapMode="none">
            {workspace.error}
          </text>
        </box>
      ) : null}
      <box height={1} flexShrink={0} paddingX={1}>
        <text fg={busy ? theme.amber : theme.dim} wrapMode="none">
          {busy
            ? 'Git operation running…'
            : workspace.output ||
              ': Git actions · f resolve conflict · Space stage · a all/hunk · Tab diff · s apply · S hunk · D discard hunk · c commit · A amend · r refresh'}
        </text>
      </box>
      {workflowTarget ? (
        <GitWorkflowMenu
          focused={visible && focused}
          {...workflowTarget}
          theme={theme}
          width={popW}
          height={popH}
          busy={busy}
          error={workspace.error}
          onRun={workspace.workflow}
          onClose={closeAction}
          onKeyHandlerReady={(handler) => {
            workflowKey.current = handler
          }}
        />
      ) : null}
      {conflictPath ? (
        <GitConflictEditor
          focused={visible && focused}
          key={conflictPath}
          cwd={root}
          path={conflictPath}
          theme={theme}
          width={popW}
          height={popH}
          busy={busy}
          error={workspace.error}
          onRun={workspace.workflow}
          onClose={closeAction}
          onKeyHandlerReady={(handler) => {
            workflowKey.current = handler
          }}
        />
      ) : null}
    </box>
  )
}
