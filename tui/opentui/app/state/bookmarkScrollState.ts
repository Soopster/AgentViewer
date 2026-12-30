/** @jsxImportSource @opentui/react */
import { useCell, drawn } from '../../cell'
import { useRef } from 'react'
import { useDistinctState } from '../../useDistinctState'
import { useEngineeringWorkspaceState, useEngineeringWorkspaceCell } from '../../engineering/state'
import { useWorkspaceRef, useWorkspaceState, useQuietWorkspaceState } from '../../workspaceContext'
import { type MessageBookmark } from '../../../../lib/messageBookmarks'
import type { RestoredReaderState } from '../effects/session'
import { type ContextUsage } from '../../../../lib/types'
import { sessionKey } from '../sessionList'

export function useBookmarkScrollState() {
  // Global bookmarks overlay (cross-session/provider browser).
  // When jumping to a bookmark in another session, remember where to land once
  // that session's transcript has loaded.
  const pendingBookmarkCursorRef = useRef<{ sessionKey: string; uuid: string } | null>(null)
  const [followTail, setFollowTail] = useEngineeringWorkspaceState('followTail', true)
  // Absolute index (into visibleTranscriptCards) of the first mounted reader
  // card when the window is detached from the tail. null = pinned to the tail
  // (derived), which is also the followTail shape. See READER_CARD_WINDOW.
  const pendingNewCountCell = useCell(0),
    setPendingNewCount = pendingNewCountCell.set
  const [unreadBoundaryKey, setUnreadBoundaryKey] = useEngineeringWorkspaceState<string | null>('unreadBoundaryKey', null)
  const resumeMarkerKeyCell = useEngineeringWorkspaceCell<string | null>('resumeMarkerKey', null),
    setResumeMarkerKey = resumeMarkerKeyCell.set
  // Kept by the workspace: a revisited workspace already has its session list and settings, so its
  // first commit can load the transcript instead of waiting for the bootstrap read to finish again.
  const [bootstrapped, setBootstrapped] = useWorkspaceState('bootstrapped', false, false)
  // Kept by the workspace (not persisted), so a remount starts with what it last restored.
  // A ref: only effects read it, and as state it rendered the root once more per session opened.
  const restoredReaderStateRef = useWorkspaceRef<RestoredReaderState>('restoredReaderState', { sessionKey: null, loaded: false, state: null })
  const contextUsageCell = useCell<ContextUsage | null>(null),
    setContextUsage = contextUsageCell.set
  const contextUsageStatusCell = useCell<'idle' | 'loading' | 'unavailable' | 'ready'>('idle'),
    setContextUsageStatus = contextUsageStatusCell.set
  const renameSessionKeyCell = useCell<string | null>(null),
    setRenameSessionKey = renameSessionKeyCell.set
  const renameDraftCell = useCell(''),
    setRenameDraft = renameDraftCell.set
  const [composerActive, setComposerActive] = useWorkspaceState('composerActive', false)
  const [composerWindowOpen, setComposerWindowOpen] = useEngineeringWorkspaceState('composerWindowOpen', false)
  const [composerHidden, setComposerHidden] = useEngineeringWorkspaceState('composerHidden', false)
  // The draft is read, not subscribed to: a keystroke must not re-render this root (see
  // useQuietWorkspaceState). `composerDraft` is its value as of this render; whatever changes
  // per key is drawn by a child that subscribes itself, or arrives through composerDraftShape.
  const composerDraftState = useQuietWorkspaceState('composerDraft', '')

  return {
    pendingBookmarkCursorRef,
    followTail,
    setFollowTail,
    pendingNewCountCell,
    setPendingNewCount,
    unreadBoundaryKey,
    setUnreadBoundaryKey,
    resumeMarkerKeyCell,
    setResumeMarkerKey,
    bootstrapped,
    setBootstrapped,
    restoredReaderStateRef,
    contextUsageCell,
    setContextUsage,
    contextUsageStatusCell,
    setContextUsageStatus,
    renameSessionKeyCell,
    setRenameSessionKey,
    renameDraftCell,
    setRenameDraft,
    composerActive,
    setComposerActive,
    composerWindowOpen,
    setComposerWindowOpen,
    composerHidden,
    setComposerHidden,
    composerDraftState,
  }
}
