import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { View } from 'nitro-ui-renderer'
import type { Client } from '../api/client'
import { askForRuns, knownRuns } from '../api/codeColors'
import { LINE, type DiffLines } from '../api/diff'
import { useDisplay } from '../state/display'
import { phone } from '../state/phone'
import { inkedRuns } from './codeInk'
import { NativeCode } from './native'
import { Text } from './Text'
import { useTheme } from './theme'

/** A block still being written changes several times a second. It is asked about once it rests. */
const RESTED_MS = 150
const NONE: number[] = []

/** Code in its language's colours once its computer has said what is what. Colour never changes its size. */
export function Code({
  client,
  language = '',
  text,
  kinds = NONE,
  numbers = NONE,
  fontSize = 13,
  wraps = false,
  inset = 0,
}: {
  /** Without one the code stays plain. */
  client?: Client | undefined
  language?: string | undefined
  fontSize?: number
  wraps?: boolean
  inset?: number
} & Partial<DiffLines> & { text: string }) {
  const theme = useTheme()
  const { scale } = useDisplay()
  const shown = useMemo(() => text.replace(/\t/g, '    ').replace(/\r/g, ''), [text])
  // Read as a store: the compiler would keep the first answer of a plain call with the same arguments.
  const wait = useCallback(
    (redraw: () => void) => {
      let stop: (() => void) | null = null
      const timer =
        phone && client && language
          ? setTimeout(() => {
              stop = askForRuns(client, language, shown, redraw)
            }, RESTED_MS)
          : null
      return () => {
        if (timer !== null) clearTimeout(timer)
        stop?.()
      }
    },
    [client, language, shown],
  )
  const runs = useSyncExternalStore(wait, () => (client && language ? knownRuns(client, language, shown).runs : null))
  const content = useMemo(
    () => ({
      text: shown,
      runs: runs ? inkedRuns(runs, theme) : NONE,
      kinds,
      numbers,
      fontSize: fontSize * scale,
      wraps,
      colors: { text: theme.text, quiet: theme.muted, added: theme.good, removed: theme.bad, hunk: theme.raised },
    }),
    [shown, runs, kinds, numbers, fontSize, scale, wraps, theme],
  )
  if (!phone) {
    if (!kinds.length)
      return (
        <Text fontSize={fontSize} color={theme.text} layout={{ paddingHorizontal: inset }}>
          {shown}
        </Text>
      )
    return (
      <View layout={{ paddingHorizontal: inset }}>
        {shown.split('\n').map((line, at) => (
          <Text
            key={at}
            fontSize={fontSize}
            color={kinds[at] === LINE.added ? theme.good : kinds[at] === LINE.removed ? theme.bad : theme.muted}
          >{`${kinds[at] === LINE.added ? '+' : kinds[at] === LINE.removed ? '−' : ' '} ${line}`}</Text>
        ))}
      </View>
    )
  }
  return <NativeCode content={content} inset={inset} />
}
