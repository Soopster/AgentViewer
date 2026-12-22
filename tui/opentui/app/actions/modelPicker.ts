/** @jsxImportSource @opentui/react */
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import React from 'react'
import { type SelectOption } from '@opentui/core'
import { readTuiSessionMetadata, readTuiComposerOptions } from '../../../../lib/tui/service'
import { type Session } from '../../../../lib/types'
import { type ModelPickerOption, type TuiCopilotPermissionMode, type TuiCopilotContextTier, type NoticeTone } from '../types'
import { sessionKey } from '../sessionList'
import { EMPTY_MODEL_PICKER, type ModelPickerCell, type ModelPickerState } from '../modelPickerState'

export async function openModelPicker({
  composerTargetSession, selectedSession, showNotice, modelPicker, setModelPickerOpen,
  setTuiCopilotPermissionModeByKey, tuiModelOverride, setTuiCopilotContextTierByKey
}: {
  composerTargetSession: Session | null
  selectedSession: Session | null
  showNotice: (tone: NoticeTone, text: string, durationMs?: number) => void
  modelPicker: ModelPickerCell
  setModelPickerOpen: React.Dispatch<React.SetStateAction<boolean>>
  setTuiCopilotPermissionModeByKey: React.Dispatch<React.SetStateAction<Record<string, TuiCopilotPermissionMode>>>
  tuiModelOverride: Record<string, string>
  setTuiCopilotContextTierByKey: React.Dispatch<React.SetStateAction<Record<string, TuiCopilotContextTier>>>
}) {
  const target = composerTargetSession ?? selectedSession
  if (!target) {
    showNotice('info', 'Pick a session first')
    return
  }
  modelPicker.set({ ...EMPTY_MODEL_PICKER, target, loading: true })
  // An answer for a session the picker has since left is not this picker's.
  const update = (change: Partial<ModelPickerState>) => modelPicker.set((current) => current.target === target ? { ...current, ...change } : current)
  setModelPickerOpen(true)
  try {
    const [meta, composerOptions] = await Promise.all([
      readTuiSessionMetadata(target),
      readTuiComposerOptions(target.sessionId, target.provider),
    ])
    const permissionOptions = (composerOptions.permissionModes ?? []).map((mode): SelectOption => ({
      name: mode.label,
      value: mode.value,
      description: mode.description ?? '',
    }))
    update({ permissions: permissionOptions })
    const reportedPermissionMode = composerOptions.currentPermissionMode
    if (target.provider === 'copilot' && (reportedPermissionMode === 'off' || reportedPermissionMode === 'auto' || reportedPermissionMode === 'on')) {
      setTuiCopilotPermissionModeByKey((prev) => ({ ...prev, [sessionKey(target)]: reportedPermissionMode }))
    }
    const options = meta.models
      .filter((m): m is { value: string; displayName?: string; description?: string } & typeof m =>
        typeof m.value === 'string' && m.value.length > 0)
      .map((m): ModelPickerOption => ({
        name: m.displayName || m.value,
        value: m.value,
        description: m.description ?? '',
        supportsEffort: m.supportsEffort,
        supportedEffortLevels: m.supportedEffortLevels,
        supportsLongContext: m.supportsLongContext,
      }))
    if (options.length === 0) {
      update({ error: 'No models reported by provider' })
      return
    }
    const currentValue = tuiModelOverride[sessionKey(target)] ?? meta.currentModel ?? options[0]!.value
    const idx = Math.max(0, options.findIndex((o) => o.value === currentValue))
    update({ models: options, modelIndex: idx })
    // The stored tier only means anything for a model that reports long-context
    // support — dropping to a model that doesn't clears a stale 'long_context'.
    if (target.provider === 'copilot' && !options[idx]?.supportsLongContext) {
      setTuiCopilotContextTierByKey((prev) => (
        prev[sessionKey(target)] ? { ...prev, [sessionKey(target)]: 'default' } : prev
      ))
    }
  } catch (err) {
    update({ error: err instanceof Error ? err.message : 'Failed to load models' })
  } finally {
    update({ loading: false })
  }
}
