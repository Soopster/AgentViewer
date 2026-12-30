/** @jsxImportSource @opentui/react */
import { type Cell, useDerivedCell } from '../../cell'
import type { TuiThemePalette } from '../../../theme'
import { useMemo } from 'react'
import { type Session } from '../../../../lib/types'
import { getProviderComposer, pickProviderExample } from '../../../../lib/providerComposer'
import { type TuiPermissionMode, type TuiCodexApproval, type TuiCopilotPermissionMode, type TuiCopilotContextTier } from '../types'
import { sessionKey } from '../sessionList'

export type UseComposerProviderGroupContext = {
  composerTargetSession: Session | null
  selectedSession: Session | null
  tuiPermissionModeByKeyCell: Cell<Record<string, 'auto' | 'default' | 'plan' | 'acceptEdits' | 'bypassPermissions' | 'dontAsk'>>
  tuiCodexApprovalByKeyCell: Cell<Record<string, TuiCodexApproval>>
  tuiCodexModeByKeyCell: Cell<Record<string, 'default' | 'plan'>>
  tuiCopilotPermissionModeByKeyCell: Cell<Record<string, TuiCopilotPermissionMode>>
  tuiCopilotContextTierByKeyCell: Cell<Record<string, TuiCopilotContextTier>>
  theme: TuiThemePalette
}

export function useComposerProviderGroup(ctx: UseComposerProviderGroupContext) {
  const {
    composerTargetSession,
    selectedSession,
    tuiPermissionModeByKeyCell,
    tuiCodexApprovalByKeyCell,
    tuiCodexModeByKeyCell,
    tuiCopilotPermissionModeByKeyCell,
    tuiCopilotContextTierByKeyCell,
    theme,
  } = ctx

  const composerProvider = composerTargetSession?.provider ?? selectedSession?.provider ?? null
  const composerPermissionModeCell = useDerivedCell<TuiPermissionMode>(
    [tuiPermissionModeByKeyCell],
    () => {
      const tuiPermissionModeByKey = tuiPermissionModeByKeyCell.get()
      if (composerTargetSession?.provider !== 'claude') return 'default'
      return tuiPermissionModeByKey[sessionKey(composerTargetSession)] ?? 'auto'
    },
    [composerTargetSession],
  )
  const composerCodexApprovalCell = useDerivedCell(
    [tuiCodexApprovalByKeyCell],
    () => (composerTargetSession?.provider === 'codex' ? (tuiCodexApprovalByKeyCell.get()[sessionKey(composerTargetSession)] ?? 'auto') : 'auto'),
    [composerTargetSession],
  )
  const composerCodexModeCell = useDerivedCell(
    [tuiCodexModeByKeyCell],
    () => (composerTargetSession?.provider === 'codex' ? (tuiCodexModeByKeyCell.get()[sessionKey(composerTargetSession)] ?? 'default') : 'default'),
    [composerTargetSession],
  )
  const composerCopilotPermissionModeCell = useDerivedCell(
    [tuiCopilotPermissionModeByKeyCell],
    () => (composerTargetSession?.provider === 'copilot' ? (tuiCopilotPermissionModeByKeyCell.get()[sessionKey(composerTargetSession)] ?? 'off') : 'off'),
    [composerTargetSession],
  )
  const composerCopilotContextTierCell = useDerivedCell(
    [tuiCopilotContextTierByKeyCell],
    () => (composerTargetSession?.provider === 'copilot' ? (tuiCopilotContextTierByKeyCell.get()[sessionKey(composerTargetSession)] ?? 'default') : 'default'),
    [composerTargetSession],
  )
  const composerConfig = useMemo(() => getProviderComposer(composerProvider), [composerProvider])
  const composerExampleSeed = useMemo(() => {
    const source = composerTargetSession?.sessionId ?? composerProvider ?? ''
    let hash = 0
    for (let i = 0; i < source.length; i += 1) hash = ((hash << 5) - hash + source.charCodeAt(i)) | 0
    return hash
  }, [composerTargetSession?.sessionId, composerProvider])
  const composerExample = useMemo(() => pickProviderExample(composerProvider, composerExampleSeed), [composerProvider, composerExampleSeed])
  const composerAccentColor = useMemo(() => {
    const key = composerConfig.tuiAccentKey
    const value = (theme as unknown as Record<string, string>)[key]
    return value ?? theme.cyan
  }, [composerConfig.tuiAccentKey, theme])

  return {
    composerProvider,
    composerPermissionModeCell,
    composerCodexApprovalCell,
    composerCodexModeCell,
    composerCopilotPermissionModeCell,
    composerCopilotContextTierCell,
    composerConfig,
    composerExample,
    composerAccentColor,
  }
}
