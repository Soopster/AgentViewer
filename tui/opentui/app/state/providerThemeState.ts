/** @jsxImportSource @opentui/react */
import { useDistinctState } from '../../useDistinctState'
import { useRef,  } from 'react'
import { useEngineeringAppState } from '../../engineering/state'
import { useWorkspaceState, useAppState } from '../../workspaceContext'
import { type TuiDensity, type TuiThemeMode, type TuiTranscriptView } from '../../../theme'
import { type TuiProviderInstanceChoice, type TuiDiffLayout } from '../../../../lib/tui/service'
import { type ProviderSelection } from '../../../../lib/types'
import { type TranscriptDiffNoteDraft, type TranscriptDiffNote } from '../transcriptDiffSelection'

export function useProviderThemeState() {
  const [provider, setProvider] = useWorkspaceState<ProviderSelection>('provider', 'claude')
  // One instance of `provider` (a second account, one ACP agent), or null for
  // all of them. The ref is what a refresh reads, so a poll already scheduled
  // lists what is selected now rather than what was selected when it was queued.
  const [providerInstanceId, setProviderInstanceId] = useWorkspaceState<string | null>('providerInstanceId', null)
  const providerInstanceIdRef = useRef<string | null>(null)
  // Kept by the workspace (not persisted): the bootstrap read on every remount then changes nothing.
  const [providerInstances, setProviderInstances] = useWorkspaceState<TuiProviderInstanceChoice[]>('providerInstanceChoices', [], false)
  const [themeMode, setThemeMode] = useAppState<TuiThemeMode>('themeMode', 'light')
  const [themeFollowsTerminal, setThemeFollowsTerminal] = useAppState('themeFollowsTerminal', false)
  const [showBorders, setShowBorders] = useAppState('showBorders', true)
  // Bumped when the terminal's reported colours change, which is what the
  // terminal-palette theme is made of.
  const [terminalPaletteEpoch, setTerminalPaletteEpoch] = useDistinctState(0)
  const themeFollowsTerminalRef = useRef(false)
  // The theme last chosen from each side; following the terminal switches between them.
  const themeSlotsRef = useRef<{ light: TuiThemeMode; dark: TuiThemeMode }>({ light: 'light', dark: 'dark' })
  const [density, setDensity] = useEngineeringAppState<TuiDensity>('density', 'balanced')
  const [diffLayout, setDiffLayout] = useEngineeringAppState<TuiDiffLayout>('diffLayout', 'stack')
  const [transcriptDiffNotes, setTranscriptDiffNotes] = useWorkspaceState<Map<string, TranscriptDiffNote>>('transcriptDiffNotes', () => new Map())
  const [transcriptDiffDraft, setTranscriptDiffDraft] = useDistinctState<TranscriptDiffNoteDraft | null>(null)
  const [pendingTranscriptDiffPrompt, setPendingTranscriptDiffPrompt] = useDistinctState<{ target: string; prompt: string } | null>(null)
  const [hoveredTranscriptDiffAnchor, setHoveredTranscriptDiffAnchor] = useDistinctState<string | null>(null)
  const [transcriptDiffPlainCardKeys, setTranscriptDiffPlainCardKeys] = useDistinctState<Set<string>>(() => new Set())
  const [transcriptDiffHiddenLineNumberCardKeys, setTranscriptDiffHiddenLineNumberCardKeys] = useDistinctState<Set<string>>(() => new Set())
  const [transcriptDiffHiddenHunkHeaderCardKeys, setTranscriptDiffHiddenHunkHeaderCardKeys] = useDistinctState<Set<string>>(() => new Set())
  const [transcriptDiffRowCursorByCardKey, setTranscriptDiffRowCursorByCardKey] = useDistinctState<Record<string, number>>({})
  const [transcriptDiffSelectionAnchorByCardKey, setTranscriptDiffSelectionAnchorByCardKey] = useDistinctState<Record<string, number>>({})
  const [agentToolCursorByGroupKey, setAgentToolCursorByGroupKey] = useDistinctState<Record<string, string>>({})
  const [transcriptView, setTranscriptView] = useAppState<TuiTranscriptView>('transcriptView', 'conversation')

  return {
    provider, setProvider, providerInstanceId, setProviderInstanceId, providerInstanceIdRef,
    providerInstances, setProviderInstances, themeMode, setThemeMode, themeFollowsTerminal,
    setThemeFollowsTerminal, showBorders, setShowBorders, terminalPaletteEpoch, setTerminalPaletteEpoch,
    themeFollowsTerminalRef, themeSlotsRef, density, setDensity, diffLayout, setDiffLayout,
    transcriptDiffNotes, setTranscriptDiffNotes, transcriptDiffDraft, setTranscriptDiffDraft,
    pendingTranscriptDiffPrompt, setPendingTranscriptDiffPrompt, hoveredTranscriptDiffAnchor,
    setHoveredTranscriptDiffAnchor, transcriptDiffPlainCardKeys, setTranscriptDiffPlainCardKeys,
    transcriptDiffHiddenLineNumberCardKeys, setTranscriptDiffHiddenLineNumberCardKeys,
    transcriptDiffHiddenHunkHeaderCardKeys, setTranscriptDiffHiddenHunkHeaderCardKeys,
    transcriptDiffRowCursorByCardKey, setTranscriptDiffRowCursorByCardKey,
    transcriptDiffSelectionAnchorByCardKey, setTranscriptDiffSelectionAnchorByCardKey,
    agentToolCursorByGroupKey, setAgentToolCursorByGroupKey, transcriptView, setTranscriptView,
  }
}
