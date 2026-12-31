/** @jsxImportSource @opentui/react */
import { actionPointer, grabPointer } from './pointer'
import { memo, useLayoutEffect, useRef } from 'react'
import { type BoxRenderable, type MouseEvent, type ScrollBoxRenderable, type TabSelectOption } from '@opentui/core'
import type { TuiThemePalette } from '../theme'
import { fitText } from './textLayout'
import { tabStripLabel } from './tabStrip'
import type { ViewIconSet } from '../viewSpec'
import { tuiIcon } from './icons'
import { ANIMATION_STEP_MS } from './app/animationClock'
import { AnimatedCells, CellHost, glyphFrames } from './app/cellAnimation'
import { SectionFrame } from './app/borders'

const FRAMES = ['◐', '◓', '◑', '◒']

export function verticalTabRailWidth(available: number, enabled: boolean): number {
  // Retain a usable pane on small terminals; the saved preference stays vertical.
  return enabled && available >= 80 ? Math.min(30, Math.floor(available / 4)) : 0
}

export const VerticalTabs = memo(function VerticalTabs({
  options,
  activeIndex,
  running,
  width,
  height,
  theme,
  iconSet,
  onClose,
  onHorizontal,
  onPress,
  onHover,
  onDrag,
  onRelease,
}: {
  options: TabSelectOption[]
  activeIndex: number
  running: ReadonlySet<string>
  width: number
  height: number
  theme: TuiThemePalette
  iconSet?: ViewIconSet
  onClose: (index: number) => void
  onHorizontal: () => void
  onHover?: (index: number | null) => void
  onPress: (index: number, event: MouseEvent) => void
  onDrag: (event: MouseEvent) => void
  onRelease: (event: MouseEvent) => void
}) {
  const scroll = useRef<ScrollBoxRenderable>(null)
  const activeRow = useRef<BoxRenderable>(null)
  useLayoutEffect(() => {
    // OpenTUI reapplies this request after layout, including on first mount.
    if (activeRow.current) scroll.current?.scrollChildIntoView(activeRow.current)
  }, [activeIndex, options.length, options[activeIndex]?.value, height])
  return (
    <SectionFrame
      theme={theme}
      id="vertical-tabs"
      width={width}
      height={height}
      flexShrink={0}
      flexDirection="column"
      border={['right']}
      borderColor={theme.border2}
      backgroundColor={theme.surface}
    >
      <box height={1} flexShrink={0} flexDirection="row" paddingX={1}>
        <text fg={theme.dim} wrapMode="none">
          Tabs
        </text>
        <box flexGrow={1} />
        <box
          id="vertical-tabs-horizontal"
          onMouse={actionPointer}
          width={3}
          onMouseDown={(event) => {
            if (event.button === 0) {
              event.stopPropagation()
              onHorizontal()
            }
          }}
        >
          <text fg={theme.cyan} selectable={false}>
            {' '}
            ⇄{' '}
          </text>
        </box>
      </box>
      <scrollbox id="vertical-tabs-scroll" ref={scroll} height={Math.max(height - 1, 1)} scrollY viewportCulling>
        {options.map((option, index) => {
          const active = index === activeIndex
          const busy = running.has(String(option.value))
          const label = tabStripLabel(option.name)
          return (
            <box
              ref={active ? activeRow : undefined}
              id={`vertical-tab:${index}`}
              onMouse={String(option.value).startsWith('popover:') ? actionPointer : grabPointer}
              key={String(option.value)}
              height={1}
              flexShrink={0}
              width={width - 1}
              flexDirection="row"
              backgroundColor={active ? theme.surface3 : theme.surface}
              onMouseOver={() => onHover?.(index)}
              onMouseOut={() => onHover?.(null)}
              onMouseDown={(event) => {
                onHover?.(null)
                onPress(index, event)
              }}
              onMouseDrag={onDrag}
              onMouseUp={onRelease}
            >
              <text fg={active ? theme.cyan : theme.dim} width={2} selectable={false}>
                {active ? '▸ ' : '  '}
              </text>
              <box width={Math.max(width - 6, 1)}>
                <CellHost>
                  <text fg={active ? theme.cyan : theme.text} wrapMode="none" selectable={false}>
                    {fitText(`${busy ? `${FRAMES[0]} ` : ''}${label}`, Math.max(width - 6, 1))}
                  </text>
                  {busy ? <AnimatedCells frames={glyphFrames(FRAMES, active ? theme.cyan : theme.text)} periodMs={ANIMATION_STEP_MS} active /> : null}
                </CellHost>
              </box>
              <box
                id={`vertical-tab-close:${index}`}
                onMouse={actionPointer}
                width={3}
                onMouseDown={(event) => {
                  if (event.button === 0) {
                    event.stopPropagation()
                    onClose(index)
                  }
                }}
              >
                <text fg={active ? theme.cyan : theme.dim} selectable={false}>{` ${tuiIcon(iconSet, 'error', '×')} `}</text>
              </box>
            </box>
          )
        })}
      </scrollbox>
    </SectionFrame>
  )
})
