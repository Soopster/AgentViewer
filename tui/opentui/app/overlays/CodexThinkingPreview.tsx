/** @jsxImportSource @opentui/react */
import type { ThinkingBlock } from '../../../../lib/types'
import type { TuiThemePalette } from '../../../theme'
import { reasoningLabel, latestReasoningSummary } from '../../../../lib/reasoningDisplay'
import { fitText } from '../../textLayout'
import { useWindowVisible } from '../../windowActivity'
import { LiveCells } from '../cellAnimation'

export function CodexThinkingPreview({ block, theme, width }: { block: ThinkingBlock; theme: TuiThemePalette; width: number }) {
  const visible = useWindowVisible()
  const titleWidth = Math.max(16, width - 8)
  const title = () => fitText(reasoningLabel(block), titleWidth)
  return (
    <box height={3} paddingX={1} backgroundColor={theme.surface2}>
      <box
        border
        borderStyle="single"
        borderColor={theme.violet}
        title={` ${title()} `}
        titleColor={theme.violet}
        height={3}
        flexGrow={1}
        paddingX={1}
        backgroundColor={theme.surface}
        overflow="hidden"
      >
        <text fg={theme.muted} wrapMode="none">
          {fitText(latestReasoningSummary(block.thinking) || 'Waiting for a reasoning summary…', Math.max(16, width - 8))}
        </text>
      </box>
      {/* The seconds move over the title; the corner, a line and a space come before it. */}
      <LiveCells read={() => [{ text: title(), fg: theme.violet }]} periodMs={1000} active={visible} left={4} width={Math.min(titleWidth, width - 7)} />
    </box>
  )
}
