/** @jsxImportSource @opentui/react */
import { isBriefWording } from './chromeText'
import { useMemo } from 'react'
import type { TuiTranscriptCard } from '../../format'
import type { TuiThemePalette } from '../../theme'
import { WindowButton } from '../WindowButton'
import { fitText } from '../textLayout'
import { firstCardIndex, promptAt, promptIndex } from './transcriptIndex'
import { stickyPromptText } from './transcriptRows'

const CONTROL_WIDTHS = [17, 13, 8]
/** Fullscreen draws this button over the window's top row; the navigation bar leaves room for it. */
export const FULLSCREEN_EXIT_LABEL = ' ⇧Z exit fullscreen '
export const FULLSCREEN_EXIT_WIDTH = [...FULLSCREEN_EXIT_LABEL].length
export function promptNavigationRows(width: number): number {
  if (width >= 80) return 1
  const available = width - 2 // horizontal padding
  let rows = 1,
    used = 0
  for (const cells of CONTROL_WIDTHS) {
    if (used && used + cells > available) {
      rows++
      used = 0
    }
    used += cells
  }
  return rows + 1
}

/** Prompt identity, rather than its text, preserves repeated identical requests. */
export function promptNavigationState(cards: readonly TuiTranscriptCard[], currentKey: string | null, following: boolean) {
  const { prompts, offsets } = promptIndex(cards)
  const current = following ? Math.max(0, prompts.length - 1) : Math.max(0, promptAt(offsets, currentKey === null ? -1 : firstCardIndex(cards, currentKey)))
  return { prompts, current }
}

/** Copied table rows should read as a request rather than Markdown scaffolding. */
export function promptNavigationPreview(card: TuiTranscriptCard): string {
  const lines = card.lines.flatMap((line) => line.text.split('\n')).filter((line) => !/^\s*\[(?:local )?image\](?:\s|$)/i.test(line))
  const separator = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/
  const plain = lines.join(' ').replace(/\s+/g, ' ').trim()
  if (!lines.some((line) => separator.test(line))) {
    // The request is its first line: what follows is usually attached context (recalled memory, plugin blocks) and the card's own "… N more" fold marker.
    const meaningful = lines.map((line) => line.replace(/\s+/g, ' ').trim()).filter((line) => line && !/^…\s*\d+ more$/.test(line))
    const first = meaningful[0] ?? ''
    return (first.endsWith(':') && meaningful[1] ? `${first} ${meaningful[1]}` : first) || plain || 'Image attachment'
  }
  return (
    lines
      .filter((line) => !separator.test(line))
      .map((line) => {
        if (!line.trim().startsWith('|') && !/^[^|]*\|(?:\s*\|)+\s*$/.test(line)) return line.trim()
        return line
          .split('|')
          .map((cell) => cell.trim())
          .filter(Boolean)
          .join(' · ')
      })
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim() || stickyPromptText(card)
  )
}

export function PromptNavigation({
  cards,
  currentKey,
  following,
  width: fullWidth,
  reserveRight = 0,
  theme,
  onJump,
  onLatest,
  onOutline,
}: {
  cards: readonly TuiTranscriptCard[]
  currentKey: string | null
  following: boolean
  width: number
  reserveRight?: number
  theme: TuiThemePalette
  onJump: (key: string) => void
  onLatest: () => void
  onOutline?: () => void
}) {
  const width = Math.max(20, fullWidth - reserveRight)
  const { prompts, current } = useMemo(() => promptNavigationState(cards, currentKey, following), [cards, currentKey, following])
  const rows = promptNavigationRows(width)
  const stacked = rows > 1
  const contentWidth = width - 2
  const labelWidth = stacked ? contentWidth : contentWidth - 41
  const prompt = prompts[current]
  const label = prompt ? `Turn ${current + 1}/${prompts.length} · ${promptNavigationPreview(prompt)}` : isBriefWording() ? 'none' : 'No prompts'
  const controls = [
    { id: 'previous-prompt', label: ' Previous prompt ', enabled: current > 0, action: () => onJump(prompts[current - 1]!.key) },
    { id: 'next-prompt', label: ' Next prompt ', enabled: current < prompts.length - 1, action: () => onJump(prompts[current + 1]!.key) },
    { id: 'latest', label: ' Latest ', enabled: true, action: onLatest },
  ]
  return (
    <box
      id="prompt-navigation"
      height={rows}
      flexShrink={0}
      paddingX={1}
      marginRight={fullWidth - width}
      flexDirection={stacked ? 'column' : 'row'}
      backgroundColor={theme.surface2}
    >
      <text id="prompt-navigation:outline" selectable={false} onMouseUp={onOutline} fg={theme.text} width={labelWidth} height={1} wrapMode="none">
        {fitText(label, labelWidth)}
      </text>
      {!stacked ? (
        <text fg={theme.dim} width={3} height={1} wrapMode="none">
          {' │ '}
        </text>
      ) : null}
      <box height={stacked ? rows - 1 : 1} width={stacked ? contentWidth : 38} flexDirection="row" flexWrap="wrap" flexShrink={0}>
        {controls.map((control) =>
          control.enabled ? (
            <WindowButton
              key={control.id}
              id={`prompt-navigation:${control.id}`}
              label={control.label}
              theme={theme}
              foreground={theme.cyan}
              background={theme.surface2}
              onPress={control.action}
            />
          ) : (
            <text key={control.id} fg={theme.dim} wrapMode="none">
              {control.label}
            </text>
          ),
        )}
      </box>
    </box>
  )
}
