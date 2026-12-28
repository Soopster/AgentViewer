import { List, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useMemo } from 'react'
import { Text } from './Text'
import { useTheme } from './theme'
import { useRows } from './useRows'

type Rows = { lines: string }

function Lines({ text }: { text: string }) {
  const theme = useTheme()
  return <Text fontSize={13} color={theme.text} layout={{ paddingHorizontal: 12 }}>{text}</Text>
}
const renderers: ListRenderers<Rows> = { lines: ({ item }) => <Lines text={item.data} /> }

/** Text of any length in a box of its own that scrolls. Never shortened: it is what a person approves. */
export function LongText({ text, height }: { text: string; height: number }) {
  const theme = useTheme()
  const items = useMemo(() => {
    const lines = text.split('\n')
    const rows: ListItem<Rows>[] = []
    for (let at = 0; at < lines.length; at += 25) {
      const part = lines.slice(at, at + 25).join('\n')
      rows.push({ type: 'lines', key: `${at}:${part}`, data: part || ' ' })
    }
    return rows
  }, [text])
  const rows = useRows<Rows>(items, ['lines'])
  // Short text gets a short box; a long one scrolls inside `height`.
  const guess = text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 38)), 0) * 18 + 20
  return (
    <List
      dataSource={rows} renderers={renderers} estimatedItemSize={200}
      contentPadding={{ top: 10, bottom: 10 }}
      layout={{ height: Math.min(height, guess), flex: 0 }}
      style={{ background: theme.card, cornerRadius: 16 }}
    />
  )
}
