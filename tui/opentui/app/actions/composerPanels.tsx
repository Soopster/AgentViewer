/** @jsxImportSource @opentui/react */
import { textPointer } from '../../pointer'
import type { Cell } from '../../cell'
import { KeyHints } from '../../mouseKeys'
import { ComposerListPanel } from '../overlays/ComposerListPanel'
import type { AgentProvider } from '../../../../lib/types'
import type { TuiThemePalette } from '../../../theme'
import type { ProviderComposerConfig } from '../../../../lib/providerComposer'
import { fitText } from '../../textLayout'
import { type SlashCommandSuggestion } from '../../../../lib/slashCommands'
import { type ComposerDraftSnapshot } from '../types'
import { composerSnapshotText, attachmentCountLabel, compactComposerEntryText, composerEntryLineCount } from '../composerInput'
import { type TuiMentionResult } from '../types'
import { type QueuedComposerSend } from '../types'
import { queueEntryMarker } from '../chromeText'
import { type RewindCandidate } from '../../rewindTargets'
import React, { type RefObject } from 'react'
import { type SyntaxStyle, type TextareaRenderable } from '@opentui/core'
import { COMPOSER_SHELL_CURSOR, COMPOSER_PROMPT_CURSOR } from '../layoutConstants'
import { composerKeyBindings } from '../composerInput'

export type RenderComposerSlashPanelContext = {
  composerActive: boolean
  composerMention: { start: number; query: string } | null
  composerSlashCommands: SlashCommandSuggestion[]
  composerSlashIndex: Cell<number>
  theme: TuiThemePalette
  composerAccentColor: string
  composerConfig: ProviderComposerConfig
}

export function runRenderComposerSlashPanel(ctx: RenderComposerSlashPanelContext, panelWidth: number, rowWidth: number) {
  const { composerActive, composerMention, composerSlashCommands, composerSlashIndex, theme, composerAccentColor, composerConfig } = ctx
  if (!composerActive || composerSlashCommands.length === 0 || composerMention) return null
  const hasHint = composerSlashCommands.some((entry) => Boolean(entry.argumentHint))
  const commandWidth = Math.max(Math.min(hasHint ? 36 : 22, Math.floor(rowWidth * (hasHint ? 0.45 : 0.3))), 8)
  return (
    <ComposerListPanel
      selected={composerSlashIndex}
      items={composerSlashCommands}
      visible={Math.min(composerSlashCommands.length, 5)}
      press="tab"
      width={panelWidth}
      rowWidth={rowWidth}
      theme={theme}
      accent={composerAccentColor}
      labelWidth={commandWidth}
      detailWidth={Math.max(rowWidth - commandWidth - 4, 4)}
      hint={`${composerConfig.label} commands · ↑↓ select · tab insert · esc cancel`}
      row={(entry) => ({
        key: entry.command,
        label: entry.argumentHint ? `${entry.command} ${entry.argumentHint}` : entry.command,
        detail: entry.section === 'skills' ? `✦ ${entry.description}` : entry.description,
      })}
    />
  )
}

export type RenderComposerHistoryPanelContext = {
  composerActive: boolean
  composerHistoryOpen: boolean
  composerMention: { start: number; query: string } | null
  sentHistory: ComposerDraftSnapshot[]
  /** Which prompts are listed, and what ⌃S switches to. */
  composerHistoryScopeLabel: string
  composerHistoryIndex: Cell<number>
  theme: TuiThemePalette
  composerAccentColor: string
}

export function runRenderComposerHistoryPanel(ctx: RenderComposerHistoryPanelContext, panelWidth: number, rowWidth: number) {
  const { composerActive, composerHistoryOpen, composerMention, sentHistory, composerHistoryScopeLabel, composerHistoryIndex, theme, composerAccentColor } = ctx
  if (!composerActive || !composerHistoryOpen || sentHistory.length === 0 || composerMention) return null
  const metaWidth = Math.max(Math.min(22, Math.floor(rowWidth * 0.28)), 10)
  return (
    <ComposerListPanel
      selected={composerHistoryIndex}
      items={sentHistory}
      newestFirst
      visible={Math.min(sentHistory.length, 6)}
      press="tab"
      width={panelWidth}
      rowWidth={rowWidth}
      theme={theme}
      accent={composerAccentColor}
      labelWidth={Math.max(rowWidth - metaWidth - 4, 8)}
      detailWidth={metaWidth}
      hint={`history: ${composerHistoryScopeLabel} · ⌃P older · ⌃N newer · tab/enter use · esc cancel`}
      row={(entry, index) => {
        const text = composerSnapshotText(entry)
        const lineCount = composerEntryLineCount(text)
        const attachmentLabel = attachmentCountLabel(entry.attachments)
        return {
          key: `history:${index}:${text.length}`,
          label: compactComposerEntryText(text),
          detail: `${lineCount} line${lineCount === 1 ? '' : 's'} · ${text.length} chars${attachmentLabel ? ` · ${attachmentLabel}` : ''}`,
        }
      }}
    />
  )
}

export type RenderComposerStashPanelContext = {
  composerActive: boolean
  composerStashOpen: boolean
  composerMention: { start: number; query: string } | null
  composerStash: ComposerDraftSnapshot[]
  composerStashIndex: Cell<number>
  theme: TuiThemePalette
  composerAccentColor: string
}

export function runRenderComposerStashPanel(ctx: RenderComposerStashPanelContext, panelWidth: number, rowWidth: number) {
  const { composerActive, composerStashOpen, composerMention, composerStash, composerStashIndex, theme, composerAccentColor } = ctx
  if (!composerActive || !composerStashOpen || composerStash.length === 0 || composerMention) return null
  const metaWidth = Math.max(Math.min(22, Math.floor(rowWidth * 0.28)), 10)
  return (
    <ComposerListPanel
      selected={composerStashIndex}
      items={composerStash}
      newestFirst
      visible={Math.min(composerStash.length, 6)}
      press="tab"
      width={panelWidth}
      rowWidth={rowWidth}
      theme={theme}
      accent={composerAccentColor}
      labelWidth={Math.max(rowWidth - metaWidth - 4, 8)}
      detailWidth={metaWidth}
      hint="stash · ⌃P older · ⌃N newer · tab/enter restore · esc close"
      row={(entry, index) => {
        const text = composerSnapshotText(entry)
        const lineCount = composerEntryLineCount(text)
        const attachmentLabel = attachmentCountLabel(entry.attachments)
        return {
          key: `stash:${index}:${text.length}`,
          label: compactComposerEntryText(text),
          detail: `${lineCount} line${lineCount === 1 ? '' : 's'} · ${text.length} chars${attachmentLabel ? ` · ${attachmentLabel}` : ''}`,
        }
      }}
    />
  )
}

export type RenderComposerMentionPanelContext = {
  composerActive: boolean
  composerMention: { start: number; query: string } | null
  composerMentionResults: TuiMentionResult[]
  composerMentionIndex: Cell<number>
  theme: TuiThemePalette
  composerAccentColor: string
  composerConfig: ProviderComposerConfig
  composerProvider: AgentProvider | null
}

export function runRenderComposerMentionPanel(ctx: RenderComposerMentionPanelContext, panelWidth: number, rowWidth: number) {
  const { composerActive, composerMention, composerMentionResults, composerMentionIndex, theme, composerAccentColor, composerConfig, composerProvider } = ctx
  if (!composerActive || !composerMention || composerMentionResults.length === 0) return null
  const basenameWidth = Math.max(Math.min(28, Math.floor(rowWidth * 0.4)), 8)
  return (
    <ComposerListPanel
      selected={composerMentionIndex}
      items={composerMentionResults}
      visible={Math.min(composerMentionResults.length, 5)}
      press="tab"
      width={panelWidth}
      rowWidth={rowWidth}
      theme={theme}
      accent={composerAccentColor}
      labelWidth={basenameWidth}
      detailWidth={Math.max(rowWidth - basenameWidth - 4, 4)}
      hint={`${composerConfig.label} ${composerProvider === 'opencode' ? 'files/agents' : 'files'} · ↑↓ select · tab insert · esc cancel`}
      row={(entry) => {
        switch (entry.kind) {
          case 'agent':
            return { key: `agent:${entry.name}`, label: `@${entry.name}`, detail: [entry.mode, entry.description].filter(Boolean).join(' · ') }
          case 'terminal':
            return { key: `terminal:${entry.handle}`, label: `@${entry.handle}`, detail: `terminal · ${entry.detail}` }
          case 'plugin':
            return {
              key: `plugin:${entry.provider}:${entry.insert}`,
              label: `@${entry.insert}`,
              detail: [entry.provider, entry.detail ?? entry.name].join(' · '),
            }
          default:
            return { key: `file:${entry.path}`, label: entry.basename, detail: entry.path }
        }
      }}
    />
  )
}

export type RenderComposerQueuePanelContext = {
  composerActive: boolean
  activeQueuedComposerSends: QueuedComposerSend[]
  theme: TuiThemePalette
  composerQueueDurable: boolean
  composerAccentColor: string
}

export function runRenderComposerQueuePanel(ctx: RenderComposerQueuePanelContext, panelWidth: number, rowWidth: number) {
  const { composerActive, activeQueuedComposerSends, theme, composerQueueDurable, composerAccentColor } = ctx
  if (!composerActive || activeQueuedComposerSends.length === 0) return null
  const visible = Math.min(activeQueuedComposerSends.length, 4)
  const hiddenCount = activeQueuedComposerSends.length - visible
  return (
    <box
      width={panelWidth}
      height={visible + (hiddenCount > 0 ? 2 : 1) + 2}
      paddingX={1}
      backgroundColor={theme.surface2}
      border
      borderStyle="single"
      borderColor={composerQueueDurable ? (theme.amber ?? theme.border2) : theme.red}
      flexDirection="column"
    >
      <KeyHints
        theme={theme}
        fg={composerQueueDurable ? (theme.amber ?? composerAccentColor) : theme.red}
        keyFg={theme.text}
        width={rowWidth}
        hint={`${composerQueueDurable ? '' : 'memory only · '}queued (${activeQueuedComposerSends.length}) · sends in order after this turn · ⌃Y edit newest · ⇧⌃Y clear`}
      />
      {activeQueuedComposerSends.slice(0, visible).map((entry, index) => {
        const compact = compactComposerEntryText(entry.text)
        const attachmentLabel = attachmentCountLabel(entry.attachments)
        const suffix = attachmentLabel ? `  ${attachmentLabel}` : ''
        return (
          <box key={entry.id} flexDirection="row" height={1} width={rowWidth}>
            <text fg={theme.dim} wrapMode="none">{`${queueEntryMarker(index)} `}</text>
            <text fg={theme.text} wrapMode="none">
              {fitText(compact, Math.max(rowWidth - 6 - suffix.length, 8))}
            </text>
            <text fg={theme.dim} wrapMode="none">
              {suffix}
            </text>
          </box>
        )
      })}
      {hiddenCount > 0 ? (
        <text fg={theme.dim} wrapMode="none">
          {fitText(`  +${hiddenCount} more queued`, rowWidth)}
        </text>
      ) : null}
    </box>
  )
}

export type RenderComposerRewindPanelContext = {
  composerActive: boolean
  composerRewindItems: RewindCandidate[] | null
  composerRewindIndex: Cell<number>
  theme: TuiThemePalette
  composerAccentColor: string
}

export function runRenderComposerRewindPanel(ctx: RenderComposerRewindPanelContext, panelWidth: number, rowWidth: number) {
  const { composerActive, composerRewindItems, composerRewindIndex, theme, composerAccentColor } = ctx
  if (!composerActive || !composerRewindItems || composerRewindItems.length === 0) return null
  return (
    <ComposerListPanel
      selected={composerRewindIndex}
      items={composerRewindItems}
      visible={Math.min(composerRewindItems.length, 6)}
      press="enter"
      width={panelWidth}
      rowWidth={rowWidth}
      theme={theme}
      accent={composerAccentColor}
      labelWidth={Math.max(rowWidth - 2, 8)}
      hint="rewind to before · ↑↓ choose · enter rewind · tab rewind + files · esc cancel"
      row={(entry) => ({ key: `rewind:${entry.uuid}`, label: compactComposerEntryText(entry.text) })}
    />
  )
}

export type RenderComposerTextareaContext = {
  composerTextareaRef: React.RefObject<TextareaRenderable | null>
  composerActive: boolean
  windowControlMode: 'identify' | 'manage' | null
  composerPlaceholder: string
  composerIcon?: string
  composerDraft: string
  composerSyntaxStyle: SyntaxStyle
  composerShellDraft: boolean
  theme: TuiThemePalette
  handleComposerContentChange: () => void
  composerChatTextareaStyle: {
    backgroundColor: string
    focusedBackgroundColor: string
    flexGrow: number
    textColor: string
    focusedTextColor: string
    placeholderColor: string
  }
  composerBaseTextareaStyle: { backgroundColor: string; textColor: string; focusedBackgroundColor: string; focusedTextColor: string; placeholderColor: string }
  composerDockTextareaStyle: {
    backgroundColor: string
    focusedBackgroundColor: string
    flexGrow: number
    textColor: string
    focusedTextColor: string
    placeholderColor: string
  }
}

export function runRenderComposerTextarea(
  ctx: RenderComposerTextareaContext,
  onSubmit: () => void,
  options?: { height?: number; width?: number; variant?: 'chat'; promptColor?: string; background?: string },
) {
  const {
    composerTextareaRef,
    composerActive,
    windowControlMode,
    composerPlaceholder,
    composerDraft,
    composerSyntaxStyle,
    composerShellDraft,
    theme,
    handleComposerContentChange,
    composerChatTextareaStyle,
    composerBaseTextareaStyle,
    composerDockTextareaStyle,
  } = ctx
  const width = options?.width
  const prefix = options?.variant !== 'chat' && width !== undefined && width > 4 ? ctx.composerIcon : undefined
  return (
    <box flexDirection="row" width={width} height={options?.height} backgroundColor={options?.background}>
      {prefix ? (
        <text
          id="composer-prompt-icon"
          width={2}
          fg={options?.promptColor ?? (composerActive ? theme.cyan : theme.dim)}
          selectable={false}
        >{`${prefix} `}</text>
      ) : null}
      <textarea
        id="composer-textarea"
        onMouse={textPointer}
        ref={composerTextareaRef}
        focused={composerActive && !windowControlMode}
        width={width === undefined ? undefined : width - (prefix ? 2 : 0)}
        height={options?.height}
        wrapMode="word"
        placeholder={composerPlaceholder}
        initialValue={composerDraft}
        keyBindings={composerKeyBindings}
        syntaxStyle={composerSyntaxStyle}
        // The default cursor is white whatever the theme, which is no cursor at
        // all on a light one.
        cursorColor={composerShellDraft ? theme.amber : theme.text}
        cursorStyle={composerShellDraft ? COMPOSER_SHELL_CURSOR : COMPOSER_PROMPT_CURSOR}
        onContentChange={handleComposerContentChange}
        onSubmit={onSubmit}
        style={
          options?.variant === 'chat'
            ? composerChatTextareaStyle
            : options?.background
              ? { ...composerBaseTextareaStyle, backgroundColor: options.background, focusedBackgroundColor: options.background }
              : options?.height
                ? composerBaseTextareaStyle
                : composerDockTextareaStyle
        }
      />
    </box>
  )
}
