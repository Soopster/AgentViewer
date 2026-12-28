import { useCallback, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { askForRuns, knownRuns } from '../api/codeColors'
import type { Client } from '../api/client'
import { useDisplay } from '../state/display'
import { phone } from '../state/phone'
import { inkedRuns } from './codeInk'
import { Text } from './Text'
import { useTheme } from './theme'

/** A block still being written changes several times a second. It is asked about once it rests. */
const RESTED_MS = 150
type Label = Parameters<NonNullable<typeof phone>['colorText']>[0]

/** Code in its language's colours once its computer has said what is what. Colour never changes its size. */
export function CodeText({ client, language, text, fontSize }: { client: Client; language: string; text: string; fontSize: number }) {
  const theme = useTheme()
  const { scale } = useDisplay()
  // Read as a store: the compiler would keep the first answer of a plain call with the same arguments.
  const wait = useCallback((redraw: () => void) => {
    let stop: (() => void) | null = null
    const timer = phone ? setTimeout(() => { stop = askForRuns(client, language, text, redraw) }, RESTED_MS) : null
    return () => { if (timer !== null) clearTimeout(timer); stop?.() }
  }, [client, language, text])
  const runs = useSyncExternalStore(wait, () => knownRuns(client, language, text).runs)
  const view = useRef<Label | null>(null)
  const ref = useMemo(() => (next: Label | null) => { view.current = next }, [])
  const colors = useMemo(() => runs && inkedRuns(runs, theme), [runs, theme])
  // The label drops its colours when its text, size or main colour changes, so those paint it again too.
  useLayoutEffect(() => { if (view.current && colors) phone?.colorText(view.current, text, colors) }, [colors, text, fontSize, scale])
  return <Text {...{ ref } as object} fontSize={fontSize} color={theme.text}>{text}</Text>
}
