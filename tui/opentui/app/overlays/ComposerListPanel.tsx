/** @jsxImportSource @opentui/react */
import { useCellValue, type Cell } from '../../cell'
import { KeyHints, menuRowMouse } from '../../mouseKeys'
import type { TuiThemePalette } from '../../../theme'
import { fitText } from '../../textLayout'

export type ComposerListRow = { key: string; label: string; detail?: string }

/** One list over the composer: commands, files, sent prompts, stashed drafts or rewind points. Moving through it renders this and nothing else. */
export function ComposerListPanel<T>({
  selected,
  items,
  newestFirst = false,
  visible,
  width,
  rowWidth,
  labelWidth,
  detailWidth,
  hint,
  press,
  theme,
  accent,
  row,
}: {
  selected: Cell<number>
  items: readonly T[]
  /** The list is kept oldest first and shown the other way round. */
  newestFirst?: boolean
  visible: number
  width: number
  rowWidth: number
  labelWidth: number
  detailWidth?: number
  hint: string
  /** The key a click on the selected row presses. */
  press: 'tab' | 'enter'
  theme: TuiThemePalette
  accent: string
  row: (item: T, index: number) => ComposerListRow
}) {
  const index = useCellValue(selected)
  const total = items.length
  const start = Math.max(0, Math.min(index - Math.floor((visible - 1) / 2), total - visible))
  const end = Math.min(total, start + visible)
  return (
    <box
      width={width}
      height={visible + 3}
      paddingX={1}
      backgroundColor={theme.surface2}
      border
      borderStyle="single"
      borderColor={theme.border2}
      flexDirection="column"
    >
      <KeyHints
        theme={theme}
        fg={accent}
        keyFg={theme.text}
        width={rowWidth}
        hint={`${hint}  (${index + 1}/${total})${start > 0 ? ' ↑' : ''}${end < total ? ' ↓' : ''}`}
      />
      {Array.from({ length: Math.max(0, end - start) }, (_, offset) => {
        const at = start + offset
        const { key, label, detail } = row(items[newestFirst ? total - 1 - at : at]!, at)
        const active = at === index
        return (
          <box key={key} flexDirection="row" height={1} width={rowWidth} {...menuRowMouse(index, at, press)}>
            <text fg={active ? accent : theme.dim} wrapMode="none">
              {active ? '▸ ' : '  '}
            </text>
            <text fg={active ? accent : theme.text} wrapMode="none">
              {fitText(label, labelWidth)}
            </text>
            {detail !== undefined ? (
              <text fg={theme.dim} wrapMode="none">
                {'  '}
              </text>
            ) : null}
            {detail !== undefined ? (
              <text fg={theme.dim} wrapMode="none">
                {fitText(detail, detailWidth ?? labelWidth)}
              </text>
            ) : null}
          </box>
        )
      })}
    </box>
  )
}
