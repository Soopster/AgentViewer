import { Linking } from 'nitro-links'
import { useCallback, useMemo } from 'react'
import type { RichTextView } from 'app-appplatform'
import { marked } from '../api/markdown'
import { plainInline } from '../api/rows'
import { useDisplay } from '../state/display'
import { phone } from '../state/phone'
import { NativeRichText } from './native'
import { Text } from './Text'
import { useTheme } from './theme'
import { useStableEvent } from './useStableEvent'

/** Markdown inside a paragraph, a list or a quote: bold, code, links that open. Parts of it can be selected. */
export function RichText({
  source,
  fontSize = 17,
  lineHeight,
  bold = false,
  color,
  onUse,
}: {
  source: string
  fontSize?: number
  lineHeight?: number
  bold?: boolean
  color?: string
  /** Puts what a person selected in the message box. */
  onUse?: ((text: string) => void) | undefined
}) {
  const theme = useTheme()
  const { scale } = useDisplay()
  const { text, runs, links } = useMemo(() => marked(source), [source])
  const size = fontSize * scale
  const line = Math.round((lineHeight ?? fontSize * 1.3) * scale)
  const ink = color ?? theme.text
  const content = useMemo(
    () => ({ text, runs, fontSize: size, lineHeight: line, bold, color: ink, quiet: theme.muted, accent: theme.accent, ground: theme.raised }),
    [text, runs, size, line, bold, ink, theme],
  )
  const open = useStableEvent((at: number) => {
    const url = links[at]
    if (url) void Linking.openURL(url).catch(() => phone?.haptic('warning'))
  })
  const use = useStableEvent((held: string) => onUse?.(held))
  const canUse = onUse !== undefined
  const ref = useCallback(
    (view: RichTextView | null) => {
      if (!view) return
      view.setOnLink(open)
      view.setOnUse(canUse ? use : undefined)
      return () => {
        view.setOnLink(undefined)
        view.setOnUse(undefined)
      }
    },
    [open, use, canUse],
  )
  if (!phone)
    return (
      <Text fontSize={fontSize} {...(lineHeight ? { lineHeight } : {})} fontWeight={bold ? 'bold' : 'regular'} color={ink}>
        {plainInline(source)}
      </Text>
    )
  return <NativeRichText ref={ref} content={content} />
}
