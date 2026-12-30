import { View } from 'nitro-ui-renderer'
import { plainInline } from '../api/rows'
import type { Table } from '../api/markdown'
import { useDisplay } from '../state/display'
import { RichText } from './RichText'
import { useTheme } from './theme'

/** Above this many, or with large text, columns become too narrow to read. */
const MAX_COLUMNS = 3
const NARROWEST = 6,
  WIDEST = 34

/** A table that fits the phone. A wide one becomes a card a row, with each value under its column's name. */
export function TableView({ table: { head, body }, fontSize }: { table: Table; fontSize: number }) {
  const theme = useTheme()
  const { scale } = useDisplay()
  if (head.length > MAX_COLUMNS || scale > 1.4) {
    return (
      <View layout={{ gap: 8 }}>
        {body.map((row, at) => (
          <View key={at} layout={{ padding: 14, gap: 6 }} style={{ background: theme.card, cornerRadius: 16 }}>
            <RichText source={row[0] || '–'} fontSize={fontSize} bold />
            {row.slice(1).map((cell, column) =>
              cell ? (
                <View key={column} layout={{ flexDirection: scale > 1.4 ? 'column' : 'row', gap: scale > 1.4 ? 1 : 12 }}>
                  <View layout={scale > 1.4 ? {} : { flex: 3 }}>
                    <RichText source={head[column + 1] ?? ''} fontSize={fontSize} color={theme.muted} />
                  </View>
                  <View layout={scale > 1.4 ? {} : { flex: 7 }}>
                    <RichText source={cell} fontSize={fontSize} />
                  </View>
                </View>
              ) : null,
            )}
          </View>
        ))}
      </View>
    )
  }
  // A column is as wide as its longest cell asks for, within reason.
  const widths = head.map((name, column) =>
    Math.min(WIDEST, Math.max(NARROWEST, ...[name, ...body.map((row) => row[column] ?? '')].map((cell) => plainInline(cell).length))),
  )
  const line = (cells: readonly string[], key: number, heading = false) => (
    <View key={key}>
      {key > 0 ? <View layout={{ height: 1 }} style={{ background: theme.border }} /> : null}
      <View layout={{ flexDirection: 'row', gap: 12, paddingHorizontal: 14, paddingVertical: 9 }}>
        {cells.map((cell, column) => (
          <View key={column} layout={{ flex: widths[column]! }}>
            {cell ? (
              <RichText source={cell} fontSize={heading ? fontSize * 0.88 : fontSize} bold={heading} {...(heading ? { color: theme.muted } : {})} />
            ) : null}
          </View>
        ))}
      </View>
    </View>
  )
  return (
    <View style={{ background: theme.card, cornerRadius: 16 }}>
      {line(head, 0, true)}
      {body.map((row, at) => line(row, at + 1))}
    </View>
  )
}
