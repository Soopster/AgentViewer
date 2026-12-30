/** @jsxImportSource @opentui/react */
import { useMemo } from 'react'
import { RGBA, SyntaxStyle } from '@opentui/core'
import { useRenderer } from '@opentui/react'
import { displayHighlightClient } from '../../../tui/opentui/shell/sdkHighlight'
import type { TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'

export function SpecMarkdown({
  text,
  width,
  theme,
  syntaxStyle,
}: {
  text: string
  width: number
  theme: TuiPluginViewProps['theme']
  syntaxStyle: SyntaxStyle | null
}) {
  const renderer = useRenderer()
  const style = useMemo(
    () =>
      syntaxStyle ??
      SyntaxStyle.fromStyles(
        {
          default: { fg: RGBA.fromHex(theme.text) },
          'markup.heading': { fg: RGBA.fromHex(theme.cyan), bold: true },
          'markup.strong': { fg: RGBA.fromHex(theme.text), bold: true },
          'markup.raw': { fg: RGBA.fromHex(theme.cyan) },
        },
        renderer.nativeScene,
      ),
    [syntaxStyle, theme, renderer],
  )
  // Template guidance lives in HTML comments; it is for the agent, not the reader.
  return (
    <markdown
      content={text.replace(/<!--[\s\S]*?(?:-->|$)/g, '')}
      syntaxStyle={style}
      treeSitterClient={displayHighlightClient}
      fg={theme.text}
      width={width}
      streaming={false}
      conceal
    />
  )
}
