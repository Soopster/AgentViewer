/** @jsxImportSource @opentui/react */
import type { TuiThemePalette } from '../../theme'
import { WindowButton } from '../WindowButton'
import { fitText } from '../textLayout'

const LOAD = '↑ Load earlier messages'
const WHY = '  · this conversation was compacted'

/** One row above a transcript that starts at a compaction. */
export function EarlierHistoryStrip({ width, theme, loading, onLoad }: { width: number; theme: TuiThemePalette; loading: boolean; onLoad: () => void }) {
  return <box id="earlier-history-strip" height={1} flexShrink={0} paddingX={1} flexDirection="row" backgroundColor={theme.surface}>
    {loading
      ? <text fg={theme.muted} wrapMode="none">{fitText('Loading earlier messages…', width - 2)}</text>
      : <WindowButton id="earlier-history-load" label={width - 2 >= LOAD.length ? LOAD : fitText(LOAD, width - 2)} theme={theme} foreground={theme.cyan} onPress={onLoad} />}
    {!loading && width - 2 >= LOAD.length + WHY.length ? <text fg={theme.muted} wrapMode="none">{WHY}</text> : null}
  </box>
}
