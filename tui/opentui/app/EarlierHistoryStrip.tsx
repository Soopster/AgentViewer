/** @jsxImportSource @opentui/react */
import type { TuiThemePalette } from '../../theme'
import type { HistoryDirection } from '../../../lib/earlierHistory'
import { WindowButton } from '../WindowButton'
import { fitText } from '../textLayout'

const LOAD = '↑ Load earlier messages'
const WHY = '  · this conversation was compacted'

/** One row above a transcript that starts at a compaction, or that has put later parts away. */
export function EarlierHistoryStrip({
  width,
  theme,
  loading,
  earlier,
  laterParts,
  onMove,
}: {
  width: number
  theme: TuiThemePalette
  loading: boolean
  earlier: boolean
  laterParts: number
  onMove: (direction: HistoryDirection) => void
}) {
  const room = width - 2
  const load = !earlier ? '' : room >= LOAD.length ? LOAD : fitText('↑ Earlier', room)
  const later = laterParts ? `↓ Load later (${laterParts} put away)` : ''
  const spare = room - load.length
  return (
    <box id="earlier-history-strip" height={1} flexShrink={0} paddingX={1} flexDirection="row" backgroundColor={theme.surface}>
      {loading ? (
        <text fg={theme.muted} wrapMode="none">
          {fitText('Loading…', room)}
        </text>
      ) : (
        <>
          {load ? <WindowButton id="earlier-history-load" label={load} theme={theme} foreground={theme.cyan} onPress={() => onMove('earlier')} /> : null}
          {load && later && spare >= 12 ? <text wrapMode="none">{'  '}</text> : null}
          {later && spare >= 12 ? (
            <WindowButton id="later-history-load" label={fitText(later, spare - 2)} theme={theme} foreground={theme.cyan} onPress={() => onMove('later')} />
          ) : load && spare >= WHY.length ? (
            <text fg={theme.muted} wrapMode="none">
              {WHY}
            </text>
          ) : null}
        </>
      )}
    </box>
  )
}
