import { List, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useMemo } from 'react'
import type { Client } from '../api/client'
import { markedLines, pieces, type DiffLines } from '../api/diff'
import { useDisplay } from '../state/display'
import { Code } from './Code'
import { Markdown } from './Markdown'
import { useTheme } from './theme'
import { estimated, useRows } from './useRows'

export type Part =
  | { kind: 'text'; text: string }
  /** Long lines continue below, so nothing of it is out of sight. */
  | { kind: 'code'; text: string; language: string }
  | { kind: 'diff'; text: string; language?: string | undefined }

const LINES = 25
const LETTERS = { text: 44, code: 38, diff: 38 }
type Rows = { text: string; code: { client: Client; language?: string | undefined } & Partial<DiffLines> & { text: string } }

const Said = ({ source }: { source: string }) => (
  <View layout={{ paddingHorizontal: 14, paddingVertical: 4 }}>
    <Markdown source={source} />
  </View>
)
const Shown = (code: Rows['code']) => (
  <View layout={{ paddingVertical: code.kinds ? 0 : 2 }}>
    <Code {...code} inset={code.kinds ? 8 : 14} wraps />
  </View>
)
const renderers: ListRenderers<Rows> = {
  text: ({ item }) => <Said source={item.data} />,
  code: ({ item }) => <Shown {...item.data} />,
}

/** What a person is asked to approve, of any length, in a box of its own that scrolls once it is long. Never shortened. */
export function Evidence({ client, parts, height }: { client: Client; parts: readonly Part[]; height: number }) {
  const theme = useTheme()
  const { scale } = useDisplay()
  const { items, guess } = useMemo(() => {
    const rows: ListItem<Rows>[] = []
    let tall = 20
    parts.forEach((part, at) => {
      const shown: Partial<DiffLines> & { text: string } = part.kind === 'diff' ? (markedLines(part.text) ?? { text: part.text }) : { text: part.text }
      const cut = shown.kinds ? pieces(shown as DiffLines, LINES) : pieces({ text: shown.text, kinds: [], numbers: [] }, LINES).map(({ text }) => ({ text }))
      cut.forEach((piece, index) => {
        const key = `${at}:${index}:${piece.text}`
        if (part.kind === 'text') rows.push({ type: 'text', key, data: piece.text || ' ' })
        else rows.push({ type: 'code', key, data: { client, language: part.language, ...piece } })
      })
      tall += 8 + shown.text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / LETTERS[part.kind])), 0) * 20 * scale
    })
    return { items: rows, guess: tall }
  }, [client, parts, scale])
  const rows = useRows<Rows>(items, ['text', 'code'])
  // What fits takes its own height, which follows the width as a phone unfolds. A list has to be told one.
  if (guess <= height) {
    return (
      <View layout={{ paddingVertical: 10 }} style={{ background: theme.card, cornerRadius: 16 }}>
        {items.map((item) =>
          item.type === 'text' ? <Said key={item.key} source={item.data as string} /> : <Shown key={item.key} {...(item.data as Rows['code'])} />,
        )}
      </View>
    )
  }
  return (
    <List
      dataSource={rows}
      renderers={renderers}
      estimatedItemSize={estimated(200)}
      contentPadding={{ top: 10, bottom: 10 }}
      layout={{ height, flex: 0 }}
      style={{ background: theme.card, cornerRadius: 16 }}
    />
  )
}
