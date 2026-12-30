/** @jsxImportSource @opentui/react */
import { useEffect, useMemo } from 'react'
import { getThemePalette, type TuiThemeMode, type TuiThemePalette } from '../../../theme'
import { useCellValue } from '../../cell'
import { selectMouse } from '../../mouseKeys'
import { fitText } from '../../textLayout'
import { modelPickerChoices, type ModelPickerCell, type ModelPickerState } from '../modelPickerState'
import { sessionKey } from '../sessionList'
import { isLightThemeMode } from '../themes'
import type { ModelPickerOption, TuiCopilotContextTier } from '../types'

const nameOnly = (options: readonly { name: string; value?: unknown }[]) => options.map(({ name, value }) => ({ name, value, description: '' }))

/** Model, effort and approvals for the composer's next turn. Mounted while open; what is typed and highlighted is its own. */
export function ModelPickerOverlay({
  picker,
  themeMode,
  theme,
  width,
  height,
  accent,
  contextTier,
  effort,
  permissionModes,
  applyModel,
  applyEffort,
  applyPermission,
}: {
  picker: ModelPickerCell
  themeMode: TuiThemeMode
  theme: TuiThemePalette
  width: number
  height: number
  accent: string
  contextTier: TuiCopilotContextTier
  effort: string
  /** The mode each session has now, by provider and session key. */
  permissionModes: Record<'claude' | 'codex' | 'copilot', Record<string, string | undefined>>
  applyModel: (option?: ModelPickerOption) => void
  applyEffort: (value: string | undefined) => void
  applyPermission: (value: string | undefined) => void
}) {
  const state = useCellValue(picker)
  const { target, focus, models, permissions, query, modelIndex, effortIndex, permissionIndex, loading, error } = state
  const { filtered, model, efforts } = useMemo(() => modelPickerChoices({ ...state, target, models, query, modelIndex }), [target, models, query, modelIndex])
  const effortNames = useMemo(() => nameOnly(efforts), [efforts])
  const permissionNames = useMemo(() => nameOnly(permissions), [permissions])
  const permissionLabel = target?.provider === 'codex' ? 'APPROVALS' : 'PERMISSIONS'
  const key = target ? sessionKey(target) : ''
  const permission =
    target?.provider === 'claude'
      ? (permissionModes.claude[key] ?? 'default')
      : target?.provider === 'codex'
        ? (permissionModes.codex[key] ?? 'auto')
        : target?.provider === 'copilot'
          ? (permissionModes.copilot[key] ?? 'off')
          : 'native'
  const point = (field: 'modelIndex' | 'effortIndex' | 'permissionIndex', to: (current: ModelPickerState) => number) =>
    picker.set((current) => (current[field] === to(current) ? current : { ...current, [field]: to(current) }))
  useEffect(
    () =>
      point('effortIndex', () =>
        Math.max(
          0,
          efforts.findIndex((option) => option.value === effort),
        ),
      ),
    [efforts, effort],
  )
  useEffect(
    () =>
      point('permissionIndex', () =>
        Math.max(
          0,
          permissions.findIndex((option) => option.value === permission),
        ),
      ),
    [permissions, permission],
  )
  useEffect(() => point('modelIndex', (current) => Math.min(current.modelIndex, Math.max(filtered.length - 1, 0))), [filtered.length])
  const focusedOption = focus === 'model' ? model : focus === 'effort' ? efforts[effortIndex] : permissions[permissionIndex]
  const focusedLabel = focus === 'model' ? 'MODEL' : focus === 'effort' ? 'EFFORT' : permissionLabel
  // Light themes borrow the dark palette, or their background washes the lists out.
  const ot = isLightThemeMode(themeMode) ? getThemePalette('dark') : theme
  const overlayWidth = Math.min(78, Math.max(width - 4, 44))
  const overlayHeight = Math.min(24, Math.max(height - 2, 14))
  const contentWidth = Math.max(overlayWidth - 5, 38)
  const headerWidth = Math.max(overlayWidth - 4, 40)
  const modelWidth = Math.max(Math.floor(contentWidth * 0.58), 22)
  const effortWidth = Math.max(contentWidth - modelWidth - 1, 15)
  const detailHeight = overlayHeight >= 18 ? 2 : 1
  const settingsContentHeight = Math.max(overlayHeight - detailHeight - 5, 8)
  const effortListHeight = Math.max(Math.min(Math.floor((settingsContentHeight - 2) * 0.45), 6), 3)
  const permissionListHeight = Math.max(settingsContentHeight - effortListHeight - 2, 3)
  return (
    <box
      position="absolute"
      top={Math.max(1, Math.floor((height - overlayHeight) / 2))}
      left={Math.max(1, Math.floor((width - overlayWidth) / 2))}
      width={overlayWidth}
      height={overlayHeight}
      border
      borderStyle="single"
      borderColor={ot.border2}
      backgroundColor={ot.surface}
      zIndex={70}
      flexDirection="column"
      title=" Composer settings "
      titleColor={accent}
      titleAlignment="left"
    >
      <box height={2} paddingX={1} flexDirection="column">
        <text fg={ot.text} wrapMode="none">
          {fitText(`${String(target?.provider ?? 'session').toUpperCase()} · MODEL · EFFORT · ${permissionLabel}`, headerWidth)}
        </text>
        <text fg={ot.dim} wrapMode="none">
          {fitText(
            target?.provider === 'copilot' && (models[modelIndex]?.supportsLongContext ?? false)
              ? `type to filter · ↑/↓ choose · tab/←/→ switch · enter apply · ⌃L context:${contextTier === 'long_context' ? 'long' : 'default'} · esc close`
              : 'type to filter · ↑/↓ choose · tab/←/→ switch · enter apply · esc close',
            headerWidth,
          )}
        </text>
      </box>
      <box height={settingsContentHeight} paddingX={1} flexDirection="row" gap={1}>
        <box width={modelWidth} flexDirection="column">
          <text fg={focus === 'model' ? ot.cyan : ot.dim} wrapMode="none">
            {`${focus === 'model' ? '▸' : ' '} MODEL · ${filtered.length}/${models.length}`}
          </text>
          {loading ? (
            <text fg={ot.dim} wrapMode="none">
              Loading provider models…
            </text>
          ) : error ? (
            <text fg={ot.red} wrapMode="word">
              {error}
            </text>
          ) : models.length === 0 ? (
            <text fg={ot.dim} wrapMode="none">
              No models available
            </text>
          ) : (
            <>
              <box height={1} flexDirection="row">
                <text fg={focus === 'model' ? ot.cyan : ot.dim}>/ </text>
                <input
                  style={{ flexGrow: 1 }}
                  focused={focus === 'model'}
                  value={query}
                  placeholder="Search name or model ID..."
                  maxLength={80}
                  onInput={(value) => {
                    picker.set((current) => (current.query === value ? current : { ...current, query: value, modelIndex: 0 }))
                  }}
                  onSubmit={() => applyModel()}
                />
              </box>
              {filtered.length === 0 ? (
                <text fg={ot.dim} wrapMode="none">
                  No matching models
                </text>
              ) : (
                <select
                  {...selectMouse()}
                  style={{ height: Math.max(settingsContentHeight - 2, 5) }}
                  focused={false}
                  options={filtered}
                  selectedIndex={modelIndex}
                  selectedBackgroundColor={focus === 'model' ? ot.surface3 : ot.surface}
                  selectedTextColor={focus === 'model' ? ot.text : ot.muted}
                  textColor={ot.muted}
                  descriptionColor={ot.dim}
                  selectedDescriptionColor={ot.cyan}
                  backgroundColor={ot.surface}
                  focusedBackgroundColor={ot.surface}
                  showScrollIndicator={false}
                  itemSpacing={0}
                  onChange={(index) => point('modelIndex', () => index)}
                  onSelect={(_, option) => {
                    if (option) applyModel(option as ModelPickerOption)
                  }}
                />
              )}
            </>
          )}
        </box>
        <box width={effortWidth} flexDirection="column">
          <text fg={focus === 'effort' ? ot.cyan : ot.dim} wrapMode="none">
            {focus === 'effort' ? '▸ EFFORT' : '  EFFORT'}
          </text>
          <select
            {...selectMouse()}
            style={{ height: effortListHeight }}
            focused={focus === 'effort'}
            options={effortNames}
            selectedIndex={effortIndex}
            selectedBackgroundColor={focus === 'effort' ? ot.surface3 : ot.surface}
            selectedTextColor={focus === 'effort' ? ot.text : ot.muted}
            textColor={ot.muted}
            descriptionColor={ot.dim}
            selectedDescriptionColor={ot.cyan}
            backgroundColor={ot.surface}
            focusedBackgroundColor={ot.surface}
            showScrollIndicator={false}
            itemSpacing={0}
            onChange={(index) => point('effortIndex', () => index)}
            onSelect={(_, option) => {
              const value = option?.value
              applyEffort(typeof value === 'string' ? value : undefined)
            }}
          />
          <text fg={focus === 'permissions' ? ot.cyan : ot.dim} wrapMode="none">
            {focus === 'permissions' ? `▸ ${permissionLabel}` : `  ${permissionLabel}`}
          </text>
          <select
            {...selectMouse()}
            style={{ height: permissionListHeight }}
            focused={focus === 'permissions'}
            options={permissionNames}
            selectedIndex={permissionIndex}
            selectedBackgroundColor={focus === 'permissions' ? ot.surface3 : ot.surface}
            selectedTextColor={focus === 'permissions' ? ot.text : ot.muted}
            textColor={ot.muted}
            descriptionColor={ot.dim}
            selectedDescriptionColor={ot.cyan}
            backgroundColor={ot.surface}
            focusedBackgroundColor={ot.surface}
            showScrollIndicator={false}
            itemSpacing={0}
            onChange={(index) => point('permissionIndex', () => index)}
            onSelect={(_, option) => {
              const value = option?.value
              applyPermission(typeof value === 'string' ? value : undefined)
            }}
          />
        </box>
      </box>
      <box height={detailHeight} paddingX={1} flexDirection="column" backgroundColor={ot.surface2}>
        <text fg={ot.cyan} wrapMode="none">
          {fitText(`${focusedLabel} · ${focusedOption?.name ?? '—'}`, headerWidth)}
        </text>
        {detailHeight > 1 ? (
          <text fg={ot.dim} wrapMode="none">
            {fitText(focusedOption?.description || String(focusedOption?.value ?? '') || 'No additional details', headerWidth)}
          </text>
        ) : null}
      </box>
    </box>
  )
}
