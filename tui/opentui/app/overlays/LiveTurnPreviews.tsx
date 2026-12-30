/** @jsxImportSource @opentui/react */
// The running turn's text as it streams, above the composer and in a window's status row. Each
// reads the text itself, so a flush redraws these few rows and nothing around them.
import { useMemo } from 'react'
import type { AgentProvider, ThinkingBlock } from '../../../../lib/types'
import type { ThreadedMessage } from '../../../../lib/threading'
import type { TuiThemePalette } from '../../../theme'
import { useLiveComposerValue, useLiveContent, useLiveSubagentText } from '../../liveTurn'
import { fitText } from '../../textLayout'
import { LIVE_PREVIEW_BODY_LINES, LivePreviewCard, wrapLivePreviewTail } from '../inlineText'
import { CodexThinkingPreview } from './CodexThinkingPreview'

const providerName = (provider: AgentProvider | null | undefined) => String(provider ?? 'agent').toUpperCase()

function useStreamedTail(name: 'composerLiveText' | 'composerLiveReasoning', width: number): string[] {
  const text = useLiveComposerValue(name, '')
  const columns = Math.max(width - 8, 14)
  return useMemo(() => wrapLivePreviewTail(text, columns, LIVE_PREVIEW_BODY_LINES), [text, columns])
}

export function LiveReplyPreview({
  provider,
  accentColor,
  theme,
  width,
}: {
  provider: AgentProvider | null
  accentColor: string
  theme: TuiThemePalette
  width: number
}) {
  return (
    <LivePreviewCard
      title={`● ASSISTANT · ${providerName(provider)} · STREAMING`}
      lines={useStreamedTail('composerLiveText', width)}
      accentColor={accentColor}
      bodyColor={theme.text}
      theme={theme}
    />
  )
}

export function LiveReasoningPreview({
  provider,
  effort,
  theme,
  width,
}: {
  provider: AgentProvider | null
  effort: string
  theme: TuiThemePalette
  width: number
}) {
  const tokens = useLiveComposerValue('composerThinkingTokens', 0)
  const count = tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : tokens
  return (
    <LivePreviewCard
      title={`✻ THINKING · ${providerName(provider)} · ${effort.toUpperCase()}${tokens > 0 ? ` · ~${count} tok` : ''}`}
      lines={useStreamedTail('composerLiveReasoning', width)}
      accentColor={theme.violet}
      bodyColor={theme.muted}
      theme={theme}
    />
  )
}

export function LiveCodexThinking({ message, theme, width }: { message: ThreadedMessage; theme: TuiThemePalette; width: number }) {
  const [live] = useLiveContent(useMemo(() => [message], [message]))
  const block = openReasoning(live!) ?? openReasoning(message)
  return block ? <CodexThinkingPreview block={block} theme={theme} width={width} /> : null
}

/** The reasoning block a Codex message is still writing. */
export const openReasoning = (message: ThreadedMessage): ThinkingBlock | undefined =>
  message.blocks.find(
    (block): block is ThinkingBlock =>
      block.type === 'thinking' && Boolean(block.reasoning) && !block.reasoning!.completed && block.reasoning!.completedAt === undefined,
  )

export function SubagentTail({ theme, width }: { theme: TuiThemePalette; width: number }) {
  const latest = Object.values(useLiveSubagentText()).findLast((text) => text.trim().length > 0)
  if (!latest) return null
  return (
    <box backgroundColor={theme.surface2} paddingX={1} paddingTop={1} flexDirection="row">
      <text fg={theme.pink} wrapMode="none">
        {'▌ '}
      </text>
      <text fg={theme.dim} wrapMode="none">
        {fitText(`↪ subagent · ${latest.replace(/\s+/g, ' ').trim().slice(-80)}`, Math.max(width - 6, 16))}
      </text>
    </box>
  )
}

export function LiveReplyLine({ accent, width }: { accent: string; width: number }) {
  const text = useLiveComposerValue('composerLiveText', '')
  return (
    <text fg={accent} wrapMode="none">
      {fitText(`● ${text.replace(/\s+/g, ' ')}`, width)}
    </text>
  )
}
