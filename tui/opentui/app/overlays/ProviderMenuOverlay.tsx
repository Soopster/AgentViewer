/** @jsxImportSource @opentui/react */
import { useLayoutEffect, useRef } from 'react'
import { type ScrollBoxRenderable, type SelectOption } from '@opentui/core'
import { useRenderer } from '@opentui/react'
import { getThemePalette, type TuiThemeMode, type TuiThemePalette } from '../../../theme'
import { type ProviderSelection, type Session } from '../../../../lib/types'
import { useCellValue, type Cell } from '../../cell'
import { MODAL_CONTENT_Z_INDEX } from '../../layers'
import { isLightThemeMode } from '../themes'

const PROVIDER_OPTION_ROWS = 2
const PROVIDER_VIEWPORT_ROWS = 10

export function ProviderMenuOverlay({
  themeMode,
  theme,
  close,
  presentationFocusMode,
  options,
  selected,
  choose,
  width,
}: {
  themeMode: TuiThemeMode
  theme: TuiThemePalette
  close: () => void
  presentationFocusMode: boolean
  options: SelectOption[]
  selected: Cell<number>
  choose: (nextProvider: ProviderSelection, targetSession?: Session | null, nextInstanceId?: string | null) => Promise<void>
  width: number
}) {
  const index = useCellValue(selected)
  // A dropdown under the rail's provider chip; the top-right corner when no chip is on screen.
  const renderer = useRenderer()
  const chip = renderer.root.findDescendantById('sidebar-provider-badge')
  // The overlay is positioned within the content row, whose top is the rail's; the chip's x/y are screen cells.
  const rail = chip ? renderer.root.findDescendantById('session-rail') : undefined
  const providerMenuPlacement =
    chip && rail ? { top: chip.y - rail.y + 1, left: Math.max(0, Math.min(chip.x, width - 34)) } : { top: presentationFocusMode ? 1 : 3, right: 2 }
  const pickProvider = (option: SelectOption | undefined) => {
    const [nextProvider, nextInstanceId] = String(option?.value ?? '').split('|') as [ProviderSelection | '', string | undefined]
    if (nextProvider) void choose(nextProvider, null, nextInstanceId ?? null)
  }
  const providerScrollRef = useRef<ScrollBoxRenderable>(null)
  useLayoutEffect(() => {
    const scroll = providerScrollRef.current
    if (!scroll || options.length === 0) return
    scroll.afterLayout(() => {
      const start = Math.min(index, options.length - 1) * PROVIDER_OPTION_ROWS
      const end = start + PROVIDER_OPTION_ROWS
      if (start < scroll.scrollTop) scroll.scrollTop = start
      else if (end > scroll.scrollTop + scroll.viewport.height) scroll.scrollTop = end - scroll.viewport.height
    })
  }, [index, options.length])
  // Light themes borrow the dark palette, or their background washes the list out.
  const ot = isLightThemeMode(themeMode) ? getThemePalette('dark') : theme
  return (
    <>
      {/* A press anywhere else closes the menu. Same layer as the menu: one lower would be under the scrim. */}
      <box
        id="provider-picker-backdrop"
        position="absolute"
        top={0}
        left={0}
        width="100%"
        height="100%"
        zIndex={MODAL_CONTENT_Z_INDEX}
        onMouseDown={(event) => {
          event.stopPropagation()
          close()
        }}
      />
      <box
        id="provider-picker"
        position="absolute"
        {...providerMenuPlacement}
        width={34}
        height={14}
        border
        borderStyle="single"
        borderColor={ot.border2}
        backgroundColor={ot.surface}
        zIndex={MODAL_CONTENT_Z_INDEX}
        flexDirection="column"
      >
        <box paddingX={1} paddingTop={1}>
          <text fg={ot.text}>PROVIDERS</text>
        </box>
        <box paddingX={1}>
          <scrollbox
            ref={providerScrollRef}
            id="provider-picker-scroll"
            height={PROVIDER_VIEWPORT_ROWS}
            width="100%"
            scrollX={false}
            focusable={false}
            verticalScrollbarOptions={{ trackOptions: { foregroundColor: ot.border2, backgroundColor: ot.surface3 } }}
          >
            <select
              id="provider-picker-list"
              height={options.length * PROVIDER_OPTION_ROWS}
              flexShrink={0}
              focused
              options={options}
              selectedIndex={index}
              selectedBackgroundColor={ot.surface3}
              selectedTextColor={ot.text}
              textColor={ot.muted}
              descriptionColor={ot.dim}
              selectedDescriptionColor={ot.cyan}
              backgroundColor={ot.surface}
              focusedBackgroundColor={ot.surface}
              itemSpacing={0}
              onMouseDown={function (event) {
                event.stopPropagation()
                if (event.button === 0) pickProvider(options[Math.floor((event.y - this.y) / PROVIDER_OPTION_ROWS)])
              }}
              onChange={selected.set}
              onSelect={(_, option) => pickProvider(option ?? undefined)}
            />
          </scrollbox>
        </box>
      </box>
    </>
  )
}
