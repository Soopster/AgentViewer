import { View } from 'nitro-ui-renderer'
import { useMemo } from 'react'
import type { Client } from '../api/client'
import { splitCode, splitHeadings } from '../api/rows'
import { Code } from './Code'
import { RichText } from './RichText'
import { TableView } from './TableView'
import { useTheme } from './theme'

/** A whole piece of Markdown in one view, for text of a known, modest length. A conversation makes a row of each part. */
export function Markdown({ client, source, fontSize = 15 }: { client?: Client; source: string; fontSize?: number }) {
  const theme = useTheme()
  const parts = useMemo(
    () =>
      splitCode(source).flatMap((part) =>
        part.code
          ? [{ ...part, heading: false, table: undefined }]
          : splitHeadings(part.text).map((piece) => ({ code: false, language: '', table: undefined, ...piece })),
      ),
    [source],
  )
  return (
    <View layout={{ gap: 8 }}>
      {parts.map((part, at) =>
        part.code ? (
          <View key={at} layout={{ paddingVertical: 10 }} style={{ background: theme.card, cornerRadius: 12 }}>
            <Code client={client} language={part.language} text={part.text} fontSize={fontSize * 0.8} inset={12} />
          </View>
        ) : part.table ? (
          <TableView key={at} table={part.table} fontSize={fontSize} />
        ) : (
          <RichText key={at} source={part.text} fontSize={part.heading ? fontSize * 1.08 : fontSize} bold={part.heading} />
        ),
      )}
    </View>
  )
}
